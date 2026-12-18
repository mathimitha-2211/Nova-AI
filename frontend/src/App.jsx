import { useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signInWithPopup, GoogleAuthProvider, signOut, updateProfile, updatePassword } from "firebase/auth";
import { auth } from "./firebase";
import "./index.css";

const API = "https://nova-ai-backend-ns80.onrender.com";
const url = (p) => p?.startsWith("http") ? p : `${API}${p || ""}`;

export default function App() {
  const [user,setUser]=useState(null), [authReady,setAuthReady]=useState(false);
  const [email,setEmail]=useState(""), [password,setPassword]=useState(""), [isSignup,setIsSignup]=useState(false), [authError,setAuthError]=useState("");
  const [chats,setChats]=useState([]), [active,setActive]=useState(null), [messages,setMessages]=useState([]);
  const [input,setInput]=useState(""), [busy,setBusy]=useState(false), [error,setError]=useState("");
  const [file,setFile]=useState(null), [menu,setMenu]=useState(false), [search,setSearch]=useState("");
  const [profileOpen,setProfileOpen]=useState(false), [profileName,setProfileName]=useState("");
  const [newPassword,setNewPassword]=useState(""), [confirmPassword,setConfirmPassword]=useState("");
  const [profileMessage,setProfileMessage]=useState(""), [profileError,setProfileError]=useState("");
  const fileRef=useRef(null), bottomRef=useRef(null);

  useEffect(()=>onAuthStateChanged(auth, u=>{setUser(u);setAuthReady(true);}),[]);
  const headers=async()=>({Authorization:`Bearer ${await user.getIdToken(true)}`});
  const loadChats=async()=>{if(!user)return;try{const r=await fetch(`${API}/api/chats`,{headers:await headers()});if(!r.ok)throw Error(await r.text());const d=await r.json();setChats(d);if(!active&&d.length)selectChat(d[0].id);}catch(e){console.error("Chat loading error:",e);setError("Backend error: "+e.message);}};
  useEffect(()=>{if(user)loadChats();else{setChats([]);setActive(null);setMessages([]);}},[user]);
  useEffect(()=>{bottomRef.current?.scrollIntoView({behavior:"smooth"});},[messages,busy]);
  async function selectChat(id){setActive(id);setError("");try{const r=await fetch(`${API}/api/chats/${id}/messages`,{headers:await headers()});if(!r.ok)throw Error();setMessages(await r.json());}catch{setError("Couldn't load this chat.");}}
  async function newChat(){setError("");const r=await fetch(`${API}/api/chats`,{method:"POST",headers:{...(await headers()),"Content-Type":"application/json"},body:JSON.stringify({title:"New chat"})});if(!r.ok){setError("Could not create chat.");return;}const c=await r.json();setChats(p=>[c,...p]);setActive(c.id);setMessages([]);}
  async function send(){
    if(busy||(!input.trim()&&!file))return;

    let id=active;if(!id){const r=await fetch(`${API}/api/chats`,{method:"POST",headers:{...(await headers()),"Content-Type":"application/json"},body:JSON.stringify({title:input.slice(0,42)||"New chat"})});const c=await r.json();id=c.id;setActive(id);setChats(p=>[c,...p]);}
    const text=input;const selected=file;setInput("");setFile(null);setBusy(true);setError("");
    const optimistic=[...messages,{id:`temp-${Date.now()}`,role:"user",content:text||`Uploaded ${selected.name}`,localFile:selected}];setMessages(optimistic);
    try{const form=new FormData();form.append("message",text);if(selected)form.append("file",selected);const r=await fetch(`${API}/api/chats/${id}/messages`,{method:"POST",headers:await headers(),body:form});const d=await r.json();if(!r.ok)throw Error(d.detail||"Message failed");const mr=await fetch(`${API}/api/chats/${id}/messages`,{headers:await headers()});setMessages(await mr.json());const cr=await fetch(`${API}/api/chats`,{headers:await headers()});setChats(await cr.json());}
    catch(e){setError(e.message||"Message failed.");setMessages(optimistic);}finally{setBusy(false);}
  }
  async function removeChat(id){if(!confirm("Delete this chat?"))return;await fetch(`${API}/api/chats/${id}`,{method:"DELETE",headers:await headers()});const next=chats.filter(c=>c.id!==id);setChats(next);if(active===id){setActive(null);setMessages([]);if(next.length)selectChat(next[0].id);}}
  async function renameChat(id){const old=chats.find(c=>c.id===id);const title=prompt("Rename chat",old?.title||"");if(!title?.trim())return;await fetch(`${API}/api/chats/${id}`,{method:"PATCH",headers:{...(await headers()),"Content-Type":"application/json"},body:JSON.stringify({title:title.trim()})});setChats(p=>p.map(c=>c.id===id?{...c,title:title.trim()}:c));}
  async function login(e){e.preventDefault();setAuthError("");try{if(isSignup)await createUserWithEmailAndPassword(auth,email,password);else await signInWithEmailAndPassword(auth,email,password);}catch(e){setAuthError(e.message);}}
  async function google(){setAuthError("");try{await signInWithPopup(auth,new GoogleAuthProvider());}catch(e){setAuthError(e.message);}}
  async function saveProfile(){
    setProfileError("");setProfileMessage("");
    const name=profileName.trim();
    if(!name){setProfileError("Please enter your display name.");return;}
    try{
      await updateProfile(auth.currentUser,{displayName:name});
      setProfileMessage("Profile updated successfully.");
    }catch(e){setProfileError(e.message);}
  }

  async function changePassword(){
    setProfileError("");setProfileMessage("");
    if(newPassword.length<6){setProfileError("Password must contain at least 6 characters.");return;}
    if(newPassword!==confirmPassword){setProfileError("Passwords do not match.");return;}
    try{
      await updatePassword(auth.currentUser,newPassword);
      setNewPassword("");setConfirmPassword("");
      setProfileMessage("Password changed successfully.");
    }catch(e){setProfileError(e.message);}
  }

  const filtered=useMemo(()=>chats.filter(c=>c.title.toLowerCase().includes(search.toLowerCase())),[chats,search]);
  if(!authReady)return <div className="center">Loading Nova AIâ€¦</div>;
  if(!user)return <div className="authPage"><form className="authCard" onSubmit={login}><div className="logoMark">âœ¦</div><h1>Welcome to Nova AI</h1><p>Your AI workspace</p><input type="email" placeholder="Email address" value={email} onChange={e=>setEmail(e.target.value)} required/><input type="password" placeholder="Password" value={password} onChange={e=>setPassword(e.target.value)} required/><button className="primary">{isSignup?"Create account":"Log in"}</button><button type="button" className="google" onClick={google}>Continue with Google</button>{authError&&<p className="error">{authError}</p>}<p className="switch" onClick={()=>setIsSignup(!isSignup)}>{isSignup?"Already have an account? Log in":"New to Nova AI? Sign up"}</p></form></div>;
  return <div className="appShell">
    <aside className="sidebar"><div className="sideTop"><div className="brand"><span className="brandIcon">âœ¦</span> Nova AI</div><button className="newChat" onClick={newChat}>ï¼‹ New chat</button><input className="search" placeholder="Search chats" value={search} onChange={e=>setSearch(e.target.value)}/></div>
      <div className="historyLabel">Your chats</div><div className="chatList">{filtered.map(c=><div className={`chatItem ${active===c.id?"selected":""}`} key={c.id}><button onClick={()=>selectChat(c.id)}>{c.title}</button><div className="chatActions"><button title="Rename" onClick={()=>renameChat(c.id)}>âœŽ</button><button title="Delete" onClick={()=>removeChat(c.id)}>â‹¯</button></div></div>)}</div>
      <div className="profileArea"><button className="profile" onClick={()=>setMenu(!menu)}><span className="avatar">{(user.displayName||user.email||"N").slice(0,1).toUpperCase()}</span><span><b>{user.displayName||user.email}</b><small>Free plan</small></span><span className="dots">â‹¯</span></button>{menu&&<div className="profileMenu">
        <button onClick={()=>{setProfileName(user.displayName||"");setProfileError("");setProfileMessage("");setProfileOpen(true);setMenu(false);}}>âš™ Profile & account</button>
        <button onClick={()=>signOut(auth)}>â†ª Log out</button>
      </div>}</div>
    </aside>
    {profileOpen&&<div className="profileOverlay" onClick={()=>setProfileOpen(false)}>
      <div className="profileCard" onClick={e=>e.stopPropagation()}>
        <div className="profileHeader">
          <h2>Profile & Account</h2>
          <button onClick={()=>setProfileOpen(false)}>Ã—</button>
        </div>
        <div className="profileIdentity">
          <div className="profileLargeAvatar">
            {user.photoURL?<img src={user.photoURL} alt="Profile"/>:(user.displayName||user.email||"N").slice(0,1).toUpperCase()}
          </div>
          <div><b>{user.displayName||"Nova AI User"}</b><small>{user.email}</small></div>
        </div>
        <label>Display name</label>
        <input value={profileName} onChange={e=>setProfileName(e.target.value)} placeholder="Your name"/>
        <button className="profileSave" onClick={saveProfile}>Save profile</button>
        <div className="profileInfo">
          <b>Account information</b>
          <p>Email: {user.email}</p>
          <p>Login method: {user.providerData.some(p=>p.providerId==="google.com")?"Google":"Email and password"}</p>
          <p>Account: Active</p>
        </div>
        {user.providerData.some(p=>p.providerId==="password")&&<div className="passwordSection">
          <b>Change password</b>
          <input type="password" placeholder="New password" value={newPassword} onChange={e=>setNewPassword(e.target.value)}/>
          <input type="password" placeholder="Confirm new password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)}/>
          <button className="profileSave" onClick={changePassword}>Update password</button>
        </div>}
        {profileMessage&&<p className="profileSuccess">{profileMessage}</p>}
        {profileError&&<p className="error">{profileError}</p>}
        <button className="profileLogout" onClick={()=>signOut(auth)}>â†ª Log out</button>
      </div>
    </div>}
    <main className="main"><header className="topbar"><span>Nova AI</span><span className="secure">â— Secure session</span></header>
      <section className="conversation">{messages.length===0?<div className="welcome"><div className="welcomeIcon">âœ¦</div><h1>What can I help with?</h1><p>Ask anything or upload a document or image for analysis.</p><div className="suggestions"><button onClick={()=>setInput("Explain artificial intelligence in simple terms")}>Explain a concept</button><button onClick={()=>fileRef.current?.click()}>Analyze a document</button></div></div>:messages.map(m=><div className={`message ${m.role}`} key={m.id}><div className="messageAvatar">{m.role==="user"?"You":"âœ¦"}</div><div className="messageBody">{m.content&&<div className="messageText">{m.content}</div>}{m.localFile&&<div className="fileChip">ðŸ“Ž {m.localFile.name}</div>}{m.attachment_url&&<div className="attachment">{m.attachment_type?.startsWith("image")||/\.(png|jpg|jpeg|webp)$/i.test(m.attachment_url)?<img src={url(m.attachment_url)} alt="Attachment"/>:<a href={url(m.attachment_url)} target="_blank" rel="noreferrer">Open attachment</a>}</div>}</div></div>)}{busy&&<div className="thinking"><span className="pulse"></span> Nova is thinkingâ€¦</div>}<div ref={bottomRef}/></section>
      {error&&<div className="errorBar">{error}</div>}
      <div className="composerWrap"><div className="composer">{file&&<div className="filePreview">ðŸ“Ž {file.name}<button onClick={()=>setFile(null)}>Ã—</button></div>}<textarea value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send();}}} placeholder="Message Nova AIâ€¦" rows="1"/><div className="composerTools"><div><button title="Attach file" onClick={()=>fileRef.current?.click()}>ï¼‹</button><input ref={fileRef} type="file" hidden accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.docx,.txt,.md,.csv,.json" onChange={e=>setFile(e.target.files?.[0]||null)}/></div><button className="sendButton" disabled={busy||(!input.trim()&&!file)} onClick={send}>{busy?"â€¦":"â†‘"}</button></div></div><small className="disclaimer">Nova AI can make mistakes. Check important information.</small></div>
    </main>
  </div>;
}



