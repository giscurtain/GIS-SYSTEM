('use strict');
const API_BASE = window.GIS_API_BASE || 'https://gis-curtain-api.giscurtains.workers.dev/api';
const loginForm=document.getElementById('loginForm');
const passwordInput=document.getElementById('password');
const togglePassword=document.getElementById('togglePassword');
const formMessage=document.getElementById('formMessage');
togglePassword.addEventListener('click',()=>{const showing=passwordInput.type==='text';passwordInput.type=showing?'password':'text';togglePassword.setAttribute('aria-label',showing?'Show password':'Hide password');});
loginForm.addEventListener('submit',async event=>{
  event.preventDefault(); formMessage.textContent='Signing in…';
  const submit=loginForm.querySelector('button[type="submit"]'); submit.disabled=true;
  try {
    const response=await fetch(`${API_BASE}/auth/login`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:document.getElementById('username').value.trim(),password:passwordInput.value})});
    const data=await response.json().catch(()=>({error:'Invalid server response.'}));
    if(!response.ok) throw new Error(data.error||'Sign in failed.');
    sessionStorage.setItem('gis_admin_token',data.token);
    document.cookie = `gis_admin_token=${encodeURIComponent(data.token)}; Path=/; Max-Age=43200; Secure; SameSite=Lax`;
    window.location.replace('dashboard.html');
  } catch(error) { formMessage.textContent=error.message; }
  finally { submit.disabled=false; }
});
