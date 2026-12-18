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
  const [sidebarOpen,setSidebarOpen]=useState(false); const [chatMenu,setChatMenu]=useState(null);
  const [input,setInput]=useState(""), [busy,setBusy]=useState(false), [error,setError]=useState("");
  const [file,setFile]=useState(null), [menu,setMenu]=useState(false), [search,setSearch]=useState("");
  const [profileOpen,setProfileOpen]=useState(false), [profileName,setProfileName]=useState("");
  const [deleteTarget,setDeleteTarget]=useState(null), [deleteBusy,setDeleteBusy]=useState(false);
  const [newPassword,setNewPassword]=useState(""), [confirmPassword,setConfirmPassword]=useState("");
  const [profileMessage,setProfileMessage]=useState(""), [profileError,setProfileError]=useState("");
  const fileRef=useRef(null), bottomRef=useRef(null);

  useEffect(()=>onAuthStateChanged(auth, u=>{setUser(u);setAuthReady(true);}),[]);
  const headers=async()=>({Authorization:`Bearer ${await user.getIdToken(true)}`});
  const loadChats=async()=>{if(!user)return;try{const r=await fetch(`${API}/api/chats`,{headers:await headers()});if(!r.ok)throw Error(await r.text());const d=await r.json();setChats(d);if(!active&&d.length)selectChat(d[0].id);}catch(e){console.error("Chat loading error:",e);setError("Backend error: "+e.message);}};
  useEffect(()=>{if(user)loadChats();else{setChats([]);setActive(null);setMessages([]);}},[user]);
  useEffect(()=>{bottomRef.current?.scrollIntoView({behavior:"smooth"});},[messages,busy]);
  async function selectChat(id){setActive(id);setError("");try{const r=await fetch(`${API}/api/chats/${id}/messages`,{headers:await headers()});if(!r.ok)throw Error();setMessages(await r.json());}catch{setError("Couldn't load this chat.");}}
  async function newChat(){setSidebarOpen(false);setError("");const r=await fetch(`${API}/api/chats`,{method:"POST",headers:{...(await headers()),"Content-Type":"application/json"},body:JSON.stringify({title:"New chat"})});if(!r.ok){setError("Could not create chat.");return;}const c=await r.json();setChats(p=>[c,...p]);setActive(c.id);setMessages([]);}
  async function send(){
    if(busy||(!input.trim()&&!file))return;

    let id=active;if(!id){const r=await fetch(`${API}/api/chats`,{method:"POST",headers:{...(await headers()),"Content-Type":"application/json"},body:JSON.stringify({title:input.slice(0,42)||"New chat"})});const c=await r.json();id=c.id;setActive(id);setChats(p=>[c,...p]);}
    const text=input;const selected=file;setInput("");setFile(null);setBusy(true);setError("");
    const optimistic=[...messages,{id:`temp-${Date.now()}`,role:"user",content:text||`Uploaded ${selected.name}`,localFile:selected}];setMessages(optimistic);
    try{const form=new FormData();form.append("message",text);if(selected)form.append("file",selected);const r=await fetch(`${API}/api/chats/${id}/messages`,{method:"POST",headers:await headers(),body:form});const d=await r.json();if(!r.ok)throw Error(d.detail||"Message failed");const mr=await fetch(`${API}/api/chats/${id}/messages`,{headers:await headers()});setMessages(await mr.json());const cr=await fetch(`${API}/api/chats`,{headers:await headers()});setChats(await cr.json());}
    catch(e){setError(e.message||"Message failed.");setMessages(optimistic);}finally{setBusy(false);}
  }
  function removeChat(id){const chat=chats.find(c=>c.id===id);if(chat)setDeleteTarget(chat);}
  async function confirmDeleteChat(){
    if(!deleteTarget||deleteBusy)return;
    setDeleteBusy(true);
    try{
      const id=deleteTarget.id;
      const r=await fetch(`${API}/api/chats/${id}`,{method:"DELETE",headers:await headers()});
      if(!r.ok)throw Error("Delete failed. Please try again.");
      const next=chats.filter(c=>c.id!==id);
      setChats(next);
      setDeleteTarget(null);
      if(active===id){setActive(null);setMessages([]);if(next.length)await selectChat(next[0].id);}
    }catch(e){setError(e.message||"Could not delete chat.");}
    finally{setDeleteBusy(false);}
  }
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
  if(!authReady)return <div className="center">Loading Nova AI…</div>;
  if(!user)return <div className="authPage"><form className="authCard" onSubmit={login}><div className="logoMark">✦</div><h1>Welcome to Nova AI</h1><p>Your AI workspace</p><input type="email" placeholder="Email address" value={email} onChange={e=>setEmail(e.target.value)} required/><input type="password" placeholder="Password" value={password} onChange={e=>setPassword(e.target.value)} required/><button className="primary">{isSignup?"Create account":"Log in"}</button><button type="button" className="google" onClick={google}>Continue with Google</button>{authError&&<p className="error">{authError}</p>}<p className="switch" onClick={()=>setIsSignup(!isSignup)}>{isSignup?"Already have an account? Log in":"New to Nova AI? Sign up"}</p></form></div>;
  return <div className="appShell">
    <aside className={`sidebar ${sidebarOpen?"sidebarOpen":""}`}><div className="sideTop"><div className="brand"><span className="brandIcon">✦</span> Nova AI</div><button className="newChat" onClick={newChat}>+ New chat</button><input className="search" placeholder="Search chats" value={search} onChange={e=>setSearch(e.target.value)}/></div>
      <div className="historyLabel">Your chats</div><div className="chatList">{filtered.map(c=><div className={`chatItem ${active===c.id?"selected":""}`} key={c.id}><button onClick={()=>{selectChat(c.id);setSidebarOpen(false);}}>{c.title}</button><div className="chatActions"><button type="button" title="Chat options" aria-label="Chat options" onClick={e=>{e.stopPropagation();setChatMenu(chatMenu===c.id?null:c.id);}}>⋯</button>{chatMenu===c.id&&<div className="chatContextMenu" onClick={e=>e.stopPropagation()}><button type="button" onClick={()=>{setChatMenu(null);renameChat(c.id);}}>✎ <span>Rename</span></button><button type="button" className="deleteOption" onClick={()=>{setChatMenu(null);removeChat(c.id);}}>⌫ <span>Delete</span></button></div>}</div></div>)}</div>
      <div className="profileArea"><button className="profile" onClick={()=>setMenu(!menu)}><span className="avatar">{(user.displayName||user.email||"N").slice(0,1).toUpperCase()}</span><span><b>{user.displayName||user.email}</b><small>Free plan</small></span><span className="dots">⋯</span></button>{menu&&<div className="profileMenu">
        <button onClick={()=>{setProfileName(user.displayName||"");setProfileError("");setProfileMessage("");setProfileOpen(true);setMenu(false);}}>⚙ Profile & account</button>
        <button onClick={()=>signOut(auth)}>↪ Log out</button>
      </div>}</div>
    </aside>
    {profileOpen&&<div className="profileOverlay" onClick={()=>setProfileOpen(false)}>
      <div className="profileCard" onClick={e=>e.stopPropagation()}>
        <div className="profileHeader">
          <h2>Profile & Account</h2>
          <button onClick={()=>setProfileOpen(false)}>×</button>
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
        <button className="profileLogout" onClick={()=>signOut(auth)}>↪ Log out</button>
      </div>
    </div>}
    {deleteTarget&&<div onClick={()=>{if(!deleteBusy)setDeleteTarget(null);}} style={{position:"fixed",inset:0,zIndex:9999,background:"rgba(0,0,0,.72)",backdropFilter:"blur(5px)",display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
      <div role="dialog" aria-modal="true" aria-labelledby="delete-title" onClick={e=>e.stopPropagation()} style={{width:"100%",maxWidth:420,background:"#201e27",border:"1px solid #403b4b",borderRadius:20,padding:26,boxShadow:"0 24px 80px rgba(0,0,0,.55)",color:"#f5f3fa"}}>
        <div style={{width:46,height:46,borderRadius:14,background:"rgba(239,68,68,.13)",display:"grid",placeItems:"center",fontSize:23,marginBottom:18}}>🗑</div>
        <h2 id="delete-title" style={{fontSize:21,margin:"0 0 10px",fontWeight:650}}>Delete this chat?</h2>
        <p style={{color:"#aaa5b5",fontSize:14,lineHeight:1.6,margin:"0 0 8px"}}><strong style={{color:"#e5e1ec"}}>{deleteTarget.title}</strong> will be permanently deleted.</p>
        <p style={{color:"#888292",fontSize:13,margin:"0 0 26px"}}>This action cannot be undone.</p>
        <div style={{display:"flex",justifyContent:"flex-end",gap:10}}>
          <button onClick={()=>setDeleteTarget(null)} disabled={deleteBusy} style={{padding:"11px 19px",borderRadius:11,border:"1px solid #494453",background:"transparent",color:"#eeeaf5",cursor:"pointer",fontWeight:600}}>Cancel</button>
          <button onClick={confirmDeleteChat} disabled={deleteBusy} style={{padding:"11px 19px",borderRadius:11,border:0,background:"#dc4545",color:"white",cursor:deleteBusy?"wait":"pointer",fontWeight:600,opacity:deleteBusy?.65:1}}>{deleteBusy?"Deleting...":"Delete chat"}</button>
        </div>
      </div>
    </div>}
    {sidebarOpen&&<button type="button" className="mobileSidebarBackdrop" aria-label="Close chat history" onClick={()=>setSidebarOpen(false)} />}
    <main className="main"><header className="topbar"><button type="button" className="mobileMenuButton" onClick={()=>setSidebarOpen(v=>!v)} aria-label="Open chat history">{String.fromCharCode(9776)}</button><span>Nova AI</span><span className="secure">● Secure session</span></header>
      <section className="conversation">{messages.length===0?<div className="welcome"><div className="welcomeIcon">✦</div><h1>What can I help with?</h1><p>Ask anything or upload a document or image for analysis.</p><div className="suggestions"><button onClick={()=>setInput("Explain artificial intelligence in simple terms")}>Explain a concept</button><button onClick={()=>fileRef.current?.click()}>Analyze a document</button></div></div>:messages.map(m=><div className={`message ${m.role}`} key={m.id}><div className="messageAvatar">{m.role==="user"?"You":"✦"}</div><div className="messageBody">{m.content&&<div className="messageText">{m.content}</div>}{m.localFile&&<div className="fileChip">📎 {m.localFile.name}</div>}{m.attachment_url&&<div className="attachment">{m.attachment_type?.startsWith("image")||/\.(png|jpg|jpeg|webp)$/i.test(m.attachment_url)?<img src={url(m.attachment_url)} alt="Attachment"/>:<a href={url(m.attachment_url)} target="_blank" rel="noreferrer">Open attachment</a>}</div>}</div></div>)}{busy&&<div className="thinking"><span className="pulse"></span> Nova is thinking…</div>}<div ref={bottomRef}/></section>
      {error&&<div className="errorBar">{error}</div>}
      <div className="composerWrap"><div className="composer">{file&&<div className="filePreview">📎 {file.name}<button onClick={()=>setFile(null)}>×</button></div>}<textarea value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send();}}} placeholder="Message Nova AI…" rows="1"/><div className="composerTools"><div><button title="Attach file" onClick={()=>fileRef.current?.click()}>+</button><input ref={fileRef} type="file" hidden accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.docx,.txt,.md,.csv,.json" onChange={e=>setFile(e.target.files?.[0]||null)}/></div><button className="sendButton" disabled={busy||(!input.trim()&&!file)} onClick={send}>{busy?"…":"↑"}</button></div></div><small className="disclaimer">Nova AI can make mistakes. Check important information.</small></div>
    </main>
  </div>;
}



