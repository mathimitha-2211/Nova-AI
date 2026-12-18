import os, io, uuid, sqlite3, base64, mimetypes, time
from pathlib import Path
from datetime import datetime, timezone
from typing import Optional
from fastapi import FastAPI, Depends, HTTPException, UploadFile, File, Form
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from dotenv import load_dotenv
import firebase_admin
from firebase_admin import credentials, auth as firebase_auth
from google import genai
from google.genai import types
from pypdf import PdfReader
from docx import Document

BASE = Path(__file__).resolve().parent
load_dotenv(BASE / ".env")
DB = BASE / "database" / "chatbot.db"
UPLOAD_DIR = BASE / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
DB.parent.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="Nova AI API")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173","http://127.0.0.1:5173","https://nova-ai-frontend-r3og.onrender.com"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")
security = HTTPBearer()

if not firebase_admin._apps:
    cred_path = Path("/etc/secrets/serviceAccountKey.json") if Path("/etc/secrets/serviceAccountKey.json").exists() else BASE / "serviceAccountKey.json"
    if not cred_path.exists():
        raise RuntimeError("backend/serviceAccountKey.json is missing")
    firebase_admin.initialize_app(credentials.Certificate(str(cred_path)))

def db():
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    return con


def init_db():
    con = db()
    try:
        tables = [r["name"] for r in con.execute(
            "SELECT name FROM sqlite_master WHERE type='table'"
        ).fetchall()]

        if "chats" not in tables:
            con.execute("""CREATE TABLE chats (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                user_id TEXT
            )""")
        else:
            info = con.execute("PRAGMA table_info(chats)").fetchall()
            id_col = next((r for r in info if r["name"] == "id"), None)
            if not id_col or id_col["type"].upper() != "INTEGER" or id_col["pk"] != 1:
                old_chats = con.execute("SELECT rowid AS _rowid, * FROM chats").fetchall()
                old_messages = con.execute(
                    "SELECT rowid AS _rowid, * FROM messages"
                ).fetchall() if "messages" in tables else []
                id_map = {}
                con.execute("DROP TABLE IF EXISTS chats_fixed")
                con.execute("""CREATE TABLE chats_fixed (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    user_id TEXT
                )""")
                for r in old_chats:
                    old_id = r["id"]
                    try:
                        new_id = int(old_id) if old_id is not None else int(r["_rowid"])
                    except (ValueError, TypeError):
                        new_id = int(r["_rowid"])
                    id_map[str(old_id)] = new_id
                    id_map[str(r["_rowid"])] = new_id
                    con.execute(
                        "INSERT OR REPLACE INTO chats_fixed(id,title,created_at,updated_at,user_id) VALUES(?,?,?,?,?)",
                        (new_id, r["title"], r["created_at"],
                         r["updated_at"] if "updated_at" in r.keys() else r["created_at"],
                         r["user_id"] if "user_id" in r.keys() else None)
                    )
                con.execute("DROP TABLE IF EXISTS messages_fixed")
                con.execute("""CREATE TABLE messages_fixed (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    chat_id INTEGER NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    attachment_url TEXT,
                    attachment_name TEXT,
                    attachment_type TEXT
                )""")
                for r in old_messages:
                    old_chat = str(r["chat_id"])
                    mapped = id_map.get(old_chat)
                    if mapped is None:
                        try: mapped = int(old_chat)
                        except ValueError: continue
                    cols = r.keys()
                    con.execute(
                        """INSERT INTO messages_fixed
                        (id,chat_id,role,content,created_at,attachment_url,attachment_name,attachment_type)
                        VALUES(?,?,?,?,?,?,?,?)""",
                        (r["id"], mapped, r["role"], r["content"], r["created_at"],
                         r["attachment_url"] if "attachment_url" in cols else None,
                         r["attachment_name"] if "attachment_name" in cols else None,
                         r["attachment_type"] if "attachment_type" in cols else None)
                    )
                if "messages" in tables:
                    con.execute("DROP TABLE messages")
                con.execute("DROP TABLE chats")
                con.execute("ALTER TABLE chats_fixed RENAME TO chats")
                con.execute("ALTER TABLE messages_fixed RENAME TO messages")

        if "messages" not in tables and not con.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='messages'"
        ).fetchone():
            con.execute("""CREATE TABLE messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                chat_id INTEGER NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL,
                attachment_url TEXT,
                attachment_name TEXT,
                attachment_type TEXT
            )""")

        cols = [r["name"] for r in con.execute("PRAGMA table_info(chats)").fetchall()]
        if "user_id" not in cols:
            con.execute("ALTER TABLE chats ADD COLUMN user_id TEXT")
        if "updated_at" not in cols:
            con.execute("ALTER TABLE chats ADD COLUMN updated_at TEXT")

        mcols = [r["name"] for r in con.execute("PRAGMA table_info(messages)").fetchall()]
        for name in ("attachment_url", "attachment_name", "attachment_type"):
            if name not in mcols:
                con.execute(f"ALTER TABLE messages ADD COLUMN {name} TEXT")
        con.commit()
    finally:
        con.close()
init_db()

def current_user(token: HTTPAuthorizationCredentials = Depends(security)):
    try:
        return firebase_auth.verify_id_token(token.credentials)["uid"]
    except Exception as exc:
        print(f"FIREBASE TOKEN ERROR: {type(exc).__name__}: {exc}", flush=True)
        raise HTTPException(status_code=401, detail="Login expired. Please sign in again.")

_GEMINI_CLIENT = None

def gemini_client():
    global _GEMINI_CLIENT

    if _GEMINI_CLIENT is None:
        key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")

        if not key:
            raise HTTPException(status_code=500, detail="GEMINI_API_KEY missing in backend/.env")

        _GEMINI_CLIENT = genai.Client(api_key=key)

    return _GEMINI_CLIENT

class ChatCreate(BaseModel):
    title: Optional[str] = "New chat"
class ChatRename(BaseModel):
    title: str
class MessageIn(BaseModel):
    message: str

def owned_chat(con, chat_id, uid):
    row = con.execute("SELECT * FROM chats WHERE id=? AND user_id=?", (chat_id,uid)).fetchone()
    if not row: raise HTTPException(status_code=404, detail="Chat not found")
    return row

@app.get("/api/health")
def health(): return {"status":"ok"}

@app.get("/api/chats")
def list_chats(uid: str = Depends(current_user)):
    con=db()
    rows=con.execute("SELECT id,title,created_at,updated_at FROM chats WHERE user_id=? ORDER BY updated_at DESC",(uid,)).fetchall()
    con.close()
    return [dict(r) for r in rows]

@app.post("/api/chats")
def create_chat(data: ChatCreate, uid: str = Depends(current_user)):
    now = datetime.now(timezone.utc).isoformat()
    title = data.title or "New chat"

    con = db()
    try:
        cursor = con.execute(
            "INSERT INTO chats(title,created_at,updated_at,user_id) VALUES(?,?,?,?)",
            (title, now, now, uid)
        )
        cid = cursor.lastrowid
        con.commit()
        return {
            "id": cid,
            "title": title,
            "created_at": now,
            "updated_at": now
        }
    finally:
        con.close()

@app.patch("/api/chats/{chat_id}")
def rename_chat(chat_id: str, data: ChatRename, uid: str = Depends(current_user)):
    con=db(); owned_chat(con,chat_id,uid)
    con.execute("UPDATE chats SET title=?,updated_at=? WHERE id=? AND user_id=?",(data.title[:100],datetime.now(timezone.utc).isoformat(),chat_id,uid))
    con.commit(); con.close(); return {"ok":True}

@app.delete("/api/chats/{chat_id}")
def delete_chat(chat_id: str, uid: str = Depends(current_user)):
    con=db(); owned_chat(con,chat_id,uid)
    con.execute("DELETE FROM messages WHERE chat_id=?",(chat_id,)); con.execute("DELETE FROM chats WHERE id=? AND user_id=?",(chat_id,uid))
    con.commit(); con.close(); return {"ok":True}

@app.get("/api/chats/{chat_id}/messages")
def get_messages(chat_id: str, uid: str = Depends(current_user)):
    con=db(); owned_chat(con,chat_id,uid)
    rows=con.execute("SELECT id,role,content,created_at,attachment_url,attachment_name,attachment_type FROM messages WHERE chat_id=? ORDER BY id",(chat_id,)).fetchall()
    con.close(); return [dict(r) for r in rows]

def save_message(con, chat_id, role, content, attachment=None):
    now=datetime.now(timezone.utc).isoformat()
    con.execute("""INSERT INTO messages(chat_id,role,content,created_at,attachment_url,attachment_name,attachment_type)
                   VALUES(?,?,?,?,?,?,?)""",(chat_id,role,content,now,attachment.get("url") if attachment else None,attachment.get("name") if attachment else None,attachment.get("type") if attachment else None))

def extract_document(path, mime):
    try:
        if mime == "application/pdf" or path.suffix.lower()==".pdf":
            reader=PdfReader(str(path)); return "\n".join((p.extract_text() or "") for p in reader.pages)[:45000]
        if path.suffix.lower()==".docx":
            doc=Document(str(path)); return "\n".join(p.text for p in doc.paragraphs)[:45000]
        if path.suffix.lower() in (".txt",".md",".csv",".json"):
            return path.read_text(encoding="utf-8",errors="ignore")[:45000]
    except Exception as e:
        return f"[Could not extract document text: {e}]"
    return ""

@app.post("/api/chats/{chat_id}/messages")
async def send_message(chat_id: str, message: str = Form(""), file: UploadFile = File(None), uid: str = Depends(current_user)):
    con=db(); chat=owned_chat(con,chat_id,uid)
    prompt=(message or "").strip()
    attachment=None
    parts=[]
    if file and file.filename:
        raw=await file.read()
        if len(raw)>20*1024*1024: con.close(); raise HTTPException(status_code=413,detail="File is too large. Maximum size is 20 MB.")
        safe_name=Path(file.filename).name
        ext=Path(safe_name).suffix.lower()
        allowed={".png",".jpg",".jpeg",".webp",".gif",".pdf",".docx",".txt",".md",".csv",".json"}
        if ext not in allowed: con.close(); raise HTTPException(status_code=400,detail="Supported: images, PDF, DOCX, TXT, MD, CSV and JSON.")
        stored=f"{uuid.uuid4().hex}{ext}"; dest=UPLOAD_DIR/stored; dest.write_bytes(raw)
        mime=file.content_type or mimetypes.guess_type(safe_name)[0] or "application/octet-stream"
        attachment={"url":f"/uploads/{stored}","name":safe_name,"type":mime}
        if mime.startswith("image/"):
            parts.append(types.Part.from_bytes(data=raw,mime_type=mime))
            parts.append(types.Part.from_text(text="Please inspect the attached image and answer the user's request."))
        else:
            extracted=extract_document(dest,mime)
            if not extracted: extracted=f"User uploaded a file named {safe_name}. Explain that text extraction is unavailable for this file."
            parts.append(types.Part.from_text(text=f"Uploaded document: {safe_name}\n\nDOCUMENT CONTENT:\n{extracted}"))
        if not prompt: prompt="Please explain or summarize the attached file."
    if not prompt and not parts:
        con.close(); raise HTTPException(status_code=400,detail="Enter a message or attach a file.")
    if not parts: parts=[types.Part.from_text(text=prompt)]
    elif prompt: parts.insert(0,types.Part.from_text(text=prompt))
    save_message(con,chat_id,"user",prompt or f"Uploaded {attachment['name']}",attachment)
    history=con.execute("SELECT role,content FROM messages WHERE chat_id=? ORDER BY id DESC LIMIT 12",(chat_id,)).fetchall()
    history=list(reversed(history))
    contents=[]
    for row in history[:-1]:
        contents.append(types.Content(role="user" if row["role"]=="user" else "model",parts=[types.Part.from_text(text=row["content"])]))
    contents.append(types.Content(role="user",parts=parts))
    try:
        response = None
        for attempt in range(3):
            try:
                response = gemini_client().models.generate_content(
                    model=os.getenv("GEMINI_CHAT_MODEL", "gemini-3.5-flash-lite"),
                    contents=contents
                )
                break
            except Exception as retry_error:
                error_text = str(retry_error)
                if attempt == 2 or not any(code in error_text for code in ["503", "UNAVAILABLE", "429", "RESOURCE_EXHAUSTED"]):
                    raise
                time.sleep(2 * (attempt + 1))
        answer=(response.text or "").strip() or "I couldn't create a text response. Please try again."
    except Exception as e:
        con.close(); raise HTTPException(status_code=502,detail=f"Gemini error: {str(e)[:500]}")
    save_message(con,chat_id,"assistant",answer)
    title=chat["title"]
    if title=="New chat" and prompt:
        title=prompt[:42]
        con.execute("UPDATE chats SET title=? WHERE id=?",(title,chat_id))
    con.execute("UPDATE chats SET updated_at=? WHERE id=?",(datetime.now(timezone.utc).isoformat(),chat_id))
    con.commit(); con.close()
    return {"reply":answer,"attachment":attachment}



