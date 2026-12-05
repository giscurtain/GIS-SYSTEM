const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};
const json = (data, status=200) => new Response(JSON.stringify(data), {status, headers:{"Content-Type":"application/json; charset=utf-8", ...cors}});
const today = () => new Date().toISOString().slice(0,10);
const makeId = (prefix) => `${prefix}${today().slice(2).replaceAll('-','')}/${crypto.randomUUID().slice(0,6).toUpperCase()}`;
const dateCode = (date) => String(date||today()).slice(2).replaceAll("-","");
async function ensureQuotationReferenceSchema(DB) {
  const columns = await DB.prepare("PRAGMA table_info(quotations)").all();
  const names = new Set((columns.results||[]).map(column=>column.name));
  if (!names.has("display_ref")) await DB.prepare("ALTER TABLE quotations ADD COLUMN display_ref TEXT").run();
  if (!names.has("historical_ref")) await DB.prepare("ALTER TABLE quotations ADD COLUMN historical_ref TEXT").run();
  await DB.prepare("CREATE TABLE IF NOT EXISTS quotation_sequences (quotation_date TEXT PRIMARY KEY, last_sequence INTEGER NOT NULL DEFAULT 0)").run();
  const pending = await DB.prepare("SELECT id,quotation_date FROM quotations WHERE display_ref IS NULL OR display_ref='' ORDER BY quotation_date,created_at,id").all();
  const counters = new Map(); const updates = [];
  for (const row of (pending.results||[])) {
    const date=row.quotation_date||today(), next=(counters.get(date)||0)+1; counters.set(date,next);
    updates.push(DB.prepare("UPDATE quotations SET display_ref=?, historical_ref=COALESCE(historical_ref,id) WHERE id=?").bind(`GISCQ${dateCode(date)}/${next}`,row.id));
  }
  if(updates.length) await DB.batch(updates);
  const dates=await DB.prepare("SELECT quotation_date,MAX(CAST(substr(display_ref,instr(display_ref,'/')+1) AS INTEGER)) max_sequence FROM quotations WHERE display_ref IS NOT NULL GROUP BY quotation_date").all();
  const seq=(dates.results||[]).map(r=>DB.prepare("INSERT INTO quotation_sequences(quotation_date,last_sequence) VALUES(?,?) ON CONFLICT(quotation_date) DO UPDATE SET last_sequence=MAX(last_sequence,excluded.last_sequence)").bind(r.quotation_date,Number(r.max_sequence)||0));
  if(seq.length) await DB.batch(seq);
  await DB.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_quotations_display_ref ON quotations(display_ref)").run();
}

async function ensureInvoiceReferenceSchema(DB){
  for (const table of ["invoices","manual_invoices"]) {
    const cols=await DB.prepare(`PRAGMA table_info(${table})`).all();
    const names=new Set((cols.results||[]).map(c=>c.name));
    if(!names.has("display_ref")) await DB.prepare(`ALTER TABLE ${table} ADD COLUMN display_ref TEXT`).run();
    if(!names.has("historical_ref")) await DB.prepare(`ALTER TABLE ${table} ADD COLUMN historical_ref TEXT`).run();
  }
  // Upgrade previously generated GISINV display references to GISIV without changing IDs or links.
  await DB.prepare("UPDATE invoices SET display_ref='GISIV'||substr(display_ref,7) WHERE display_ref LIKE 'GISINV%'").run();
  await DB.prepare("UPDATE manual_invoices SET display_ref='GISIV'||substr(display_ref,7) WHERE display_ref LIKE 'GISINV%'").run();
  await DB.prepare("CREATE TABLE IF NOT EXISTS invoice_sequences (invoice_date TEXT PRIMARY KEY,last_sequence INTEGER NOT NULL DEFAULT 0)").run();
  const pending=await DB.prepare(`SELECT id,invoice_date,created_at FROM (
    SELECT id,invoice_date,created_at FROM invoices WHERE display_ref IS NULL OR display_ref=''
    UNION ALL SELECT id,invoice_date,created_at FROM manual_invoices WHERE display_ref IS NULL OR display_ref=''
  ) ORDER BY invoice_date,created_at,id`).all();
  const counts=new Map(), updates=[];
  for(const row of pending.results||[]){
    const date=row.invoice_date||today(),seq=(counts.get(date)||0)+1;counts.set(date,seq);
    const ref=`GISIV${dateCode(date)}/${seq}`;
    const old=await DB.prepare("SELECT id FROM invoices WHERE id=?").bind(row.id).first();
    const table=old?"invoices":"manual_invoices";
    updates.push(DB.prepare(`UPDATE ${table} SET display_ref=?,historical_ref=COALESCE(historical_ref,id) WHERE id=?`).bind(ref,row.id));
  }
  if(updates.length) await DB.batch(updates);
  const dates=await DB.prepare(`SELECT invoice_date,MAX(CAST(substr(display_ref,instr(display_ref,'/')+1) AS INTEGER)) max_sequence FROM (
    SELECT invoice_date,display_ref FROM invoices WHERE display_ref IS NOT NULL
    UNION ALL SELECT invoice_date,display_ref FROM manual_invoices WHERE display_ref IS NOT NULL
  ) GROUP BY invoice_date`).all();
  const seq=(dates.results||[]).map(r=>DB.prepare("INSERT INTO invoice_sequences(invoice_date,last_sequence) VALUES(?,?) ON CONFLICT(invoice_date) DO UPDATE SET last_sequence=MAX(last_sequence,excluded.last_sequence)").bind(r.invoice_date,Number(r.max_sequence)||0));
  if(seq.length) await DB.batch(seq);
  await DB.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_display_ref ON invoices(display_ref)").run();
  await DB.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_manual_invoices_display_ref ON manual_invoices(display_ref)").run();
}
async function nextInvoiceReference(DB,date){
  const row=await DB.prepare("INSERT INTO invoice_sequences(invoice_date,last_sequence) VALUES(?,1) ON CONFLICT(invoice_date) DO UPDATE SET last_sequence=last_sequence+1 RETURNING last_sequence").bind(date).first();
  return `GISIV${dateCode(date)}/${row.last_sequence}`;
}

async function nextQuotationReference(DB,date){
 const row=await DB.prepare("INSERT INTO quotation_sequences(quotation_date,last_sequence) VALUES(?,1) ON CONFLICT(quotation_date) DO UPDATE SET last_sequence=last_sequence+1 RETURNING last_sequence").bind(date).first();
 return `GISCQ${dateCode(date)}/${row.last_sequence}`;
}


// Additive business-field upgrades. Existing customer/quotation/invoice rows are preserved.
async function ensureBusinessFields(DB){
  const addCols=async(table,defs)=>{const info=await DB.prepare(`PRAGMA table_info(${table})`).all();const names=new Set((info.results||[]).map(x=>x.name));for(const [name,type] of defs)if(!names.has(name))await DB.prepare(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`).run();};
  await addCols("customers",[["is_system","INTEGER NOT NULL DEFAULT 0"]]);
  for(const table of ["quotations","invoices","manual_invoices"]) await addCols(table,[["installation_charges","REAL NOT NULL DEFAULT 0"],["transport_charges","REAL NOT NULL DEFAULT 0"],["grand_total","REAL NOT NULL DEFAULT 0"]]);
}
async function getOrCreateWalkInCustomer(DB){
  let c=await DB.prepare("SELECT id FROM customers WHERE is_system=1 ORDER BY created_at LIMIT 1").first();
  if(c)return c.id;
  const id=makeId("GISCUSSYS");
  await DB.prepare("INSERT INTO customers(id,name,phone,second_phone,is_system) VALUES(?,?,?,?,1)").bind(id,"Walk-in Customer","N/A",null).run();
  return id;
}

// Authentication tables are additive. Existing business tables and records are untouched.
async function ensureAuthSchema(DB) {
  await DB.prepare(`CREATE TABLE IF NOT EXISTS admin_users (
    id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL, password_salt TEXT NOT NULL,
    password_iterations INTEGER NOT NULL DEFAULT 100000,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await DB.prepare(`CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await DB.prepare(`CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry ON auth_sessions(expires_at)`).run();
  await DB.prepare(`CREATE TABLE IF NOT EXISTS auth_attempts (
    attempt_key TEXT PRIMARY KEY, failures INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0
  )`).run();
}
const encoder = new TextEncoder();
const toHex = bytes => [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
const fromHex = hex => new Uint8Array((hex.match(/.{1,2}/g)||[]).map(x=>parseInt(x,16)));
async function sha256(value) { return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(value))); }
async function derivePassword(password, saltHex, iterations=100000) {
  const key=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:fromHex(saltHex),iterations,hash:'SHA-256'},key,256);
  return toHex(bits);
}
function randomHex(length=16) { const b=new Uint8Array(length); crypto.getRandomValues(b); return toHex(b); }
async function authenticateRequest(request, DB) {
  const token=(request.headers.get('Authorization')||'').replace(/^Bearer\s+/i,'').trim();
  if(!token) return null;
  const hash=await sha256(token), now=Math.floor(Date.now()/1000);
  const session=await DB.prepare(`SELECT s.user_id,u.username FROM auth_sessions s JOIN admin_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?`).bind(hash,now).first();
  if(!session) return null;
  return session;
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null,{headers:cors});
    const url = new URL(request.url), path=url.pathname.replace(/^\/api/,"");
    try {
      await ensureQuotationReferenceSchema(env.DB);
      if (request.method === "GET" && path === "/health") return json({ok:true,database:"Cloudflare D1"});
      await ensureAuthSchema(env.DB);
      // Public authentication endpoints.
      if (request.method === "POST" && path === "/auth/setup") {
        if (!env.BOOTSTRAP_SECRET) return json({error:"Worker BOOTSTRAP_SECRET is not configured. Set it before first-time setup."},503);
        const body=await request.json();
        const setupSecret=String(body.setupSecret||'');
        const username=String(body.username||'').trim();
        const password=String(body.password||'');
        if (setupSecret !== env.BOOTSTRAP_SECRET) return json({error:"Invalid setup key."},403);
        if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username) || password.length<12 || password.length>128) return json({error:"Username must be 3-40 characters. Password must be at least 12 characters."},400);
        const existing=await env.DB.prepare("SELECT COUNT(*) AS n FROM admin_users").first();
        if (Number(existing?.n||0)>0) return json({error:"Administrator setup has already been completed."},409);
        const salt=randomHex(16), iterations=100000, passwordHash=await derivePassword(password,salt,iterations);
        const id=`GISADMIN-${crypto.randomUUID()}`;
        try { await env.DB.prepare("INSERT INTO admin_users(id,username,password_hash,password_salt,password_iterations) VALUES(?,?,?,?,?)").bind(id,username,passwordHash,salt,iterations).run(); }
        catch(e) { return json({error:"Administrator setup could not be completed."},409); }
        return json({ok:true,message:"Administrator account created. You can now sign in."},201);
      }
      if (request.method === "POST" && path === "/auth/login") {
        const body=await request.json();
        const username=String(body.username||'').trim(), password=String(body.password||'');
        const ip=request.headers.get('CF-Connecting-IP')||'unknown';
        const attemptKey=await sha256(`${ip}:${username.toLowerCase()}`);
        const attempt=await env.DB.prepare("SELECT failures,locked_until FROM auth_attempts WHERE attempt_key=?").bind(attemptKey).first();
        const now=Math.floor(Date.now()/1000);
        if(Number(attempt?.locked_until||0)>now) return json({error:"Too many failed attempts. Please try again in 1 minute."},429);
        const user=await env.DB.prepare("SELECT * FROM admin_users WHERE username=? COLLATE NOCASE").bind(username).first();
        let valid=false;
        if(user && password.length<=128) {
          const candidate=await derivePassword(password,user.password_salt,Number(user.password_iterations)||100000);
          valid=candidate===user.password_hash;
        }
        if(!valid) {
          const failures=Number(attempt?.failures||0)+1, lockedUntil=failures>=8?now+60:0;
          await env.DB.prepare("INSERT INTO auth_attempts(attempt_key,failures,locked_until) VALUES(?,?,?) ON CONFLICT(attempt_key) DO UPDATE SET failures=excluded.failures,locked_until=excluded.locked_until").bind(attemptKey,failures,lockedUntil).run();
          if (lockedUntil > now) return json({error:"Too many failed attempts. Please try again in 1 minute."},429);
          return json({error:"Username or password is incorrect."},401);
        }
        await env.DB.prepare("DELETE FROM auth_attempts WHERE attempt_key=?").bind(attemptKey).run();
        const token=randomHex(32), tokenHash=await sha256(token), expiresAt=now+43200;
        await env.DB.prepare("INSERT INTO auth_sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").bind(tokenHash,user.id,expiresAt).run();
        return json({ok:true,token,expiresAt,user:{username:user.username}});
      }
      if (request.method === "GET" && path === "/auth/me") {
        const user=await authenticateRequest(request,env.DB);
        if(!user) return json({error:"Authentication required."},401);
        return json({ok:true,user:{username:user.username}});
      }
      if (request.method === "POST" && path === "/auth/logout") {
        const token=(request.headers.get('Authorization')||'').replace(/^Bearer\s+/i,'').trim();
        if(token) await env.DB.prepare("DELETE FROM auth_sessions WHERE token_hash=?").bind(await sha256(token)).run();
        return json({ok:true});
      }
      // All business-data endpoints require a valid administrator session.
      const publicAuthPaths=["/auth/setup","/auth/login","/auth/me","/auth/logout"];
      if(!publicAuthPaths.includes(path)) {
        const user=await authenticateRequest(request,env.DB);
        if(!user) return json({error:"Session expired. Please sign in again."},401);
      }
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS manual_invoices (
        id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id), invoice_date TEXT NOT NULL,
        subtotal REAL NOT NULL, discount REAL NOT NULL DEFAULT 0, total REAL NOT NULL,
        advance REAL NOT NULL DEFAULT 0, balance REAL NOT NULL DEFAULT 0, notes TEXT, terms TEXT,
        status TEXT NOT NULL DEFAULT 'Issued', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS manual_invoice_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id TEXT NOT NULL REFERENCES manual_invoices(id) ON DELETE CASCADE,
        description TEXT NOT NULL, qty REAL NOT NULL, rate REAL NOT NULL, amount REAL NOT NULL
      )`).run();
      await ensureInvoiceReferenceSchema(env.DB);
      await ensureBusinessFields(env.DB);
      if (request.method === "GET" && path === "/dashboard") {
        const [counts, recent, customers, invoices, monthly] = await Promise.all([
          env.DB.prepare(`SELECT (SELECT COUNT(*) FROM customers WHERE COALESCE(is_system,0)=0) customerCount,(SELECT COUNT(*) FROM quotations) quotationCount,((SELECT COUNT(*) FROM invoices)+(SELECT COUNT(*) FROM manual_invoices)) invoiceCount,(SELECT COUNT(*) FROM quotations WHERE status='Draft') pendingCount`).first(),
          env.DB.prepare(`SELECT q.id,q.display_ref,q.historical_ref,q.quotation_date date,q.total,q.status,c.name customer_name,i.display_ref invoice_display_ref FROM quotations q JOIN customers c ON c.id=q.customer_id LEFT JOIN invoices i ON i.quotation_id=q.id ORDER BY q.created_at DESC LIMIT 10`).all(),
          env.DB.prepare(`SELECT id,name,phone FROM customers WHERE COALESCE(is_system,0)=0 ORDER BY created_at DESC LIMIT 10`).all(),
          env.DB.prepare(`SELECT * FROM (
            SELECT i.id,i.display_ref,i.historical_ref,i.quotation_id,i.customer_id,i.total,i.invoice_date date,i.status,c.name customer_name,i.created_at FROM invoices i LEFT JOIN customers c ON c.id=i.customer_id
            UNION ALL
            SELECT m.id,m.display_ref,m.historical_ref,NULL quotation_id,m.customer_id,m.total,m.invoice_date date,m.status,c.name customer_name,m.created_at FROM manual_invoices m LEFT JOIN customers c ON c.id=m.customer_id
          ) ORDER BY created_at DESC LIMIT 50`).all(),
          env.DB.prepare(`SELECT strftime('%Y-%m', quotation_date) month, COUNT(*) count FROM quotations WHERE quotation_date >= date('now','start of month','-5 months') GROUP BY strftime('%Y-%m', quotation_date)`).all()
        ]);
        return json({...counts,recentQuotations:recent.results||[],customers:customers.results||[],invoices:invoices.results||[],monthlyActivity:monthly.results||[]});
      }
      if (request.method === "GET" && path === "/search") {
        const type=url.searchParams.get("type"), q=`%${(url.searchParams.get("q")||"").trim()}%`;
        if(type==="customer") {const r=await env.DB.prepare(`SELECT id,'customer' type,name customer,phone date,NULL amount,'Customer' status FROM customers WHERE COALESCE(is_system,0)=0 AND (id LIKE ? OR name LIKE ? OR phone LIKE ?) ORDER BY created_at DESC LIMIT 50`).bind(q,q,q).all();return json({results:r.results||[]});}
        if(type==="quotation") {const r=await env.DB.prepare(`SELECT q.id,q.display_ref,q.historical_ref,'quotation' type,c.name customer,q.quotation_date date,q.total amount,q.status FROM quotations q JOIN customers c ON c.id=q.customer_id WHERE q.id LIKE ? OR q.display_ref LIKE ? OR q.historical_ref LIKE ? OR c.name LIKE ? ORDER BY q.created_at DESC LIMIT 50`).bind(q,q,q,q).all();return json({results:r.results||[]});}
        if(type==="invoice") {const r=await env.DB.prepare(`SELECT * FROM (
          SELECT i.id,i.display_ref,i.historical_ref,i.quotation_id,q.display_ref quotation_ref,'invoice' type,c.name customer,i.invoice_date date,i.total amount,i.status,i.created_at FROM invoices i LEFT JOIN customers c ON c.id=i.customer_id LEFT JOIN quotations q ON q.id=i.quotation_id
          UNION ALL
          SELECT m.id,m.display_ref,m.historical_ref,NULL quotation_id,NULL quotation_ref,'invoice' type,c.name customer,m.invoice_date date,m.total amount,m.status,m.created_at FROM manual_invoices m LEFT JOIN customers c ON c.id=m.customer_id
        ) WHERE id LIKE ? OR display_ref LIKE ? OR historical_ref LIKE ? OR quotation_id LIKE ? OR customer LIKE ? ORDER BY created_at DESC LIMIT 50`).bind(q,q,q,q,q).all();return json({results:r.results||[]});}
        return json({error:"Invalid search type"},400);
      }
      if(request.method==="POST" && path==="/customers"){
        const body=await request.json(),name=String(body.name||"").trim(),phone=String(body.phone||"").trim();
        if(!name||!phone)return json({error:"Customer name and contact number are required."},400);
        const id=makeId("GISCUS");
        await env.DB.prepare("INSERT INTO customers(id,name,phone,second_phone,is_system) VALUES(?,?,?,?,0)").bind(id,name,phone,body.secondPhone||null).run();
        return json({ok:true,customerId:id},201);
      }
      if(request.method==="DELETE" && path.startsWith("/quotations/")){
        const id=decodeURIComponent(path.split("/")[2]);
        const linked=await env.DB.prepare("SELECT id FROM invoices WHERE quotation_id=?").bind(id).first();
        if(linked)return json({error:"Delete the linked invoice first before deleting this quotation."},409);
        const result=await env.DB.prepare("DELETE FROM quotations WHERE id=?").bind(id).run();
        return json({ok:true,deleted:result.meta?.changes||0});
      }
      if(request.method==="DELETE" && path.startsWith("/invoices/")){
        const id=decodeURIComponent(path.split("/")[2]);
        const linked=await env.DB.prepare("SELECT quotation_id FROM invoices WHERE id=?").bind(id).first();
        if(linked?.quotation_id)await env.DB.prepare("UPDATE quotations SET status='Draft' WHERE id=?").bind(linked.quotation_id).run();
        const a=await env.DB.prepare("DELETE FROM invoices WHERE id=?").bind(id).run();
        const b=await env.DB.prepare("DELETE FROM manual_invoices WHERE id=?").bind(id).run();
        return json({ok:true,deleted:(a.meta?.changes||0)+(b.meta?.changes||0)});
      }
      if (request.method === "GET" && path.startsWith("/quotations/")) {
        const id=decodeURIComponent(path.split("/")[2]);
        const quotation=await env.DB.prepare(`SELECT q.*,c.name customer_name,c.phone,c.second_phone FROM quotations q LEFT JOIN customers c ON c.id=q.customer_id WHERE q.id=?`).bind(id).first();
        if(!quotation)return json({error:"Quotation not found"},404);
        const items=await env.DB.prepare(`SELECT description,qty,rate,amount FROM quotation_items WHERE quotation_id=?`).bind(id).all();
        return json({quotation,items:items.results||[]});
      }
      if (request.method === "GET" && path.startsWith("/invoices/")) {
        const id=decodeURIComponent(path.split("/")[2]);
        let invoice=await env.DB.prepare(`SELECT i.*,c.name customer_name,c.phone,c.second_phone,q.notes,q.terms,i.display_ref,i.historical_ref,q.display_ref quotation_ref,q.historical_ref quotation_historical_ref FROM invoices i LEFT JOIN customers c ON c.id=i.customer_id LEFT JOIN quotations q ON q.id=i.quotation_id WHERE i.id=?`).bind(id).first();
        let items;
        if(invoice) items=await env.DB.prepare(`SELECT description,qty,rate,amount FROM invoice_items WHERE invoice_id=?`).bind(id).all();
        else {
          invoice=await env.DB.prepare(`SELECT m.*,c.name customer_name,c.phone,c.second_phone,m.display_ref,m.historical_ref,NULL quotation_ref,NULL quotation_historical_ref FROM manual_invoices m LEFT JOIN customers c ON c.id=m.customer_id WHERE m.id=?`).bind(id).first();
          if(!invoice)return json({error:"Invoice not found"},404);
          items=await env.DB.prepare(`SELECT description,qty,rate,amount FROM manual_invoice_items WHERE invoice_id=?`).bind(id).all();
        }
        return json({invoice,items:items.results||[]});
      }
      if (request.method === "GET" && path.startsWith("/customers/")) {
        const id=decodeURIComponent(path.split("/")[2]);
        const customer=await env.DB.prepare(`SELECT * FROM customers WHERE id=?`).bind(id).first();
        if(!customer)return json({error:"Customer not found"},404);
        const [qs,is]=await Promise.all([env.DB.prepare(`SELECT id,total,status FROM quotations WHERE customer_id=? ORDER BY created_at DESC`).bind(id).all(),env.DB.prepare(`SELECT id,total FROM invoices WHERE customer_id=? ORDER BY created_at DESC`).bind(id).all()]);
        return json({customer,quotations:qs.results||[],invoices:is.results||[]});
      }
      if (request.method === "POST" && path === "/quotations") {
        const body=await request.json(),c=body.customer||{},items=Array.isArray(body.items)?body.items:[];
        if(!items.length)return json({error:"At least one quotation item is required."},400);
        if(items.some(x=>!String(x.description||'').trim()||!(Number(x.qty)>0)||Number(x.rate)<0))return json({error:"Invalid quotation item."},400);
        const subtotal=items.reduce((sum,x)=>sum+Number(x.qty)*Number(x.rate),0);
        const installation=Math.max(0,Number(body.installationCharges)||0),transport=Math.max(0,Number(body.transportCharges)||0),grand=subtotal+installation+transport,discount=Math.max(0,Number(body.discount)||0),net=Math.max(0,grand-discount),advance=Math.max(0,Number(body.advance)||0);
        let customerId=null;
        if(c.name?.trim()||c.phone?.trim()){
          if(!c.name?.trim()||!c.phone?.trim())return json({error:"Enter both customer name and contact number, or leave customer details empty."},400);
          const existing=await env.DB.prepare("SELECT id FROM customers WHERE phone=? AND COALESCE(is_system,0)=0 ORDER BY created_at LIMIT 1").bind(c.phone.trim()).first();
          customerId=existing?.id||makeId("GISCUS");
          if(!existing) await env.DB.prepare("INSERT INTO customers(id,name,phone,second_phone,is_system) VALUES(?,?,?,?,0)").bind(customerId,c.name.trim(),c.phone.trim(),c.secondPhone||null).run();
          else await env.DB.prepare("UPDATE customers SET name=?,second_phone=? WHERE id=?").bind(c.name.trim(),c.secondPhone||null,customerId).run();
        }else customerId=await getOrCreateWalkInCustomer(env.DB);
        const quotationId=makeId("GISCQID"),quotationDate=today(),quotationRef=await nextQuotationReference(env.DB,quotationDate);
        const statements=[env.DB.prepare(`INSERT INTO quotations(id,customer_id,quotation_date,subtotal,discount,total,advance,balance,notes,terms,status,display_ref,historical_ref,installation_charges,transport_charges,grand_total) VALUES(?,?,?,?,?,?,?,?,?,?, 'Draft',?,NULL,?,?,?)`).bind(quotationId,customerId,quotationDate,subtotal,discount,net,advance,Math.max(0,net-advance),body.notes||"",body.terms||"",quotationRef,installation,transport,grand)];
        for(const item of items)statements.push(env.DB.prepare(`INSERT INTO quotation_items(quotation_id,description,qty,rate,amount) VALUES(?,?,?,?,?)`).bind(quotationId,String(item.description).trim(),Number(item.qty),Number(item.rate),Number(item.qty)*Number(item.rate)));
        await env.DB.batch(statements);
        return json({ok:true,customerId,quotationId,quotationRef,status:"Draft"},201);
      }
      if (request.method === "POST" && path === "/invoices") {
        const body=await request.json(),c=body.customer||{},items=Array.isArray(body.items)?body.items:[];
        if(!items.length)return json({error:"At least one invoice item is required."},400);
        if(items.some(x=>!String(x.description||"").trim()||!(Number(x.qty)>0)||Number(x.rate)<0))return json({error:"Invalid invoice item."},400);
        const subtotal=items.reduce((sum,x)=>sum+Number(x.qty)*Number(x.rate),0),installation=Math.max(0,Number(body.installationCharges)||0),transport=Math.max(0,Number(body.transportCharges)||0),grand=subtotal+installation+transport,discount=Math.max(0,Number(body.discount)||0),net=Math.max(0,grand-discount),advance=Math.max(0,Number(body.advance)||0);
        let customerId=null;
        if(c.name?.trim()||c.phone?.trim()){
          if(!c.name?.trim()||!c.phone?.trim())return json({error:"Enter both customer name and contact number, or leave customer details empty."},400);
          const existing=await env.DB.prepare("SELECT id FROM customers WHERE phone=? AND COALESCE(is_system,0)=0 ORDER BY created_at LIMIT 1").bind(c.phone.trim()).first();
          customerId=existing?.id||makeId("GISCUS");
          if(!existing)await env.DB.prepare("INSERT INTO customers(id,name,phone,second_phone,is_system) VALUES(?,?,?,?,0)").bind(customerId,c.name.trim(),c.phone.trim(),c.secondPhone||null).run();
          else await env.DB.prepare("UPDATE customers SET name=?,second_phone=? WHERE id=?").bind(c.name.trim(),c.secondPhone||null,customerId).run();
        }else customerId=await getOrCreateWalkInCustomer(env.DB);
        const invoiceId=makeId("GISINVID"),invoiceDate=today(),invoiceRef=await nextInvoiceReference(env.DB,invoiceDate);
        const statements=[env.DB.prepare(`INSERT INTO manual_invoices(id,customer_id,invoice_date,subtotal,discount,total,advance,balance,notes,terms,status,display_ref,historical_ref,installation_charges,transport_charges,grand_total) VALUES(?,?,?,?,?,?,?,?,?,?,'Issued',?,NULL,?,?,?)`).bind(invoiceId,customerId,invoiceDate,subtotal,discount,net,advance,Math.max(0,net-advance),body.notes||"",body.terms||"",invoiceRef,installation,transport,grand)];
        for(const item of items)statements.push(env.DB.prepare(`INSERT INTO manual_invoice_items(invoice_id,description,qty,rate,amount) VALUES(?,?,?,?,?)`).bind(invoiceId,String(item.description).trim(),Number(item.qty),Number(item.rate),Number(item.qty)*Number(item.rate)));
        await env.DB.batch(statements);
        return json({ok:true,customerId,invoiceId,invoiceRef,status:"Issued"},201);
      }
      if (request.method === "POST" && path.startsWith("/invoices/from-quotation/")) {
        const quotationId=decodeURIComponent(path.split("/").pop());
        const q=await env.DB.prepare(`SELECT * FROM quotations WHERE id=?`).bind(quotationId).first();
        if(!q)return json({error:"Quotation not found"},404);
        const existing=await env.DB.prepare(`SELECT id FROM invoices WHERE quotation_id=?`).bind(quotationId).first();
        if(existing)return json({error:"An invoice already exists for this quotation.",invoiceId:existing.id},409);
        const invoiceId=makeId("GISINVID"),invoiceDate=today(),invoiceRef=await nextInvoiceReference(env.DB,invoiceDate);
        const items=await env.DB.prepare(`SELECT description,qty,rate,amount FROM quotation_items WHERE quotation_id=?`).bind(quotationId).all();
        const statements=[env.DB.prepare(`INSERT INTO invoices(id,quotation_id,customer_id,invoice_date,subtotal,discount,total,advance,balance,status,display_ref,historical_ref,installation_charges,transport_charges,grand_total) VALUES(?,?,?,?,?,?,?,?,?,'Issued',?,NULL,?,?,?)`).bind(invoiceId,q.id,q.customer_id,invoiceDate,q.subtotal,q.discount,q.total,q.advance,q.balance,invoiceRef,q.installation_charges||0,q.transport_charges||0,q.grand_total||q.total)];
        for(const item of items.results||[])statements.push(env.DB.prepare(`INSERT INTO invoice_items(invoice_id,description,qty,rate,amount) VALUES(?,?,?,?,?)`).bind(invoiceId,item.description,item.qty,item.rate,item.amount));
        statements.push(env.DB.prepare(`UPDATE quotations SET status='Invoiced' WHERE id=?`).bind(quotationId));
        await env.DB.batch(statements);
        return json({ok:true,invoiceId,invoiceRef,quotationId},201);
      }
      return json({error:"Not found"},404);
    } catch (error) { return json({error:error.message||"Server error"},500); }
  }
};
