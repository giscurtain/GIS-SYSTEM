// Live records are loaded from the Cloudflare Worker API (Cloudflare D1).
let customers = [];
let quotations = [];
let invoices = [];
const API_BASE = window.GIS_API_BASE || "https://gis-curtain-api.giscurtains.workers.dev/api";

const $ = id => document.getElementById(id);
const sidebar=$("sidebar"),overlay=$("mobileOverlay"),toast=$("toast");
let toastTimer,currentSearchType="quotation";

function money(value){return "Rs. "+Number(value).toLocaleString("en-LK",{minimumFractionDigits:2,maximumFractionDigits:2});}
function showToast(message){toast.textContent=message;toast.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove("show"),2600);}
function closeMobileMenu(){sidebar.classList.remove("open");overlay.classList.remove("show");}
function openMobileMenu(){sidebar.classList.add("open");overlay.classList.add("show");}
$("mobileMenuBtn").addEventListener("click",openMobileMenu);
overlay.addEventListener("click",closeMobileMenu);

function setPage(page){
  // Keep the global quick-search bar on the Dashboard only.
  // Hide it while viewing quotation, invoice, search, or other inner pages.
  $("headerSearches")?.classList.toggle("hidden", page !== "Dashboard");
  $("breadcrumbPage").textContent=page;
  $("dashboardPage").classList.add("hidden");
  $("searchPage").classList.add("hidden");
  $("simplePage").classList.add("hidden");
  $("quotationFormPage").classList.add("hidden");
  $("invoiceFormPage").classList.add("hidden");
  $("customerDetail").classList.add("hidden");
  if(page==="Dashboard"){$("dashboardPage").classList.remove("hidden");}
  else if(page==="Create Quotation"){$("quotationFormPage").classList.remove("hidden");}
  else if(page==="Create Invoice"){
    $("invoiceFormPage").classList.remove("hidden");
    // Always show the first editable invoice item row, matching the quotation form.
    if($("invoiceItems") && $("invoiceItems").children.length===0) addInvoiceItem();
  }
  else if(page==="Search Quotations"||page==="Search Invoice"||page==="Search Customers"){
    $("searchPage").classList.remove("hidden");
    currentSearchType=page==="Search Quotations"?"quotation":page==="Search Invoice"?"invoice":"customer";
    configureSearch();
  }else{
    $("simplePage").classList.remove("hidden");
    if(page === "Invoices") renderInvoices();
    if(page === "New Quotation") renderNewQuotationRecords();
    $("simpleTitle").textContent=page;
    $("placeholderHeading").textContent=page;
    const isQuotation = page === "New Quotation";
    $("simpleDescription").textContent = isQuotation ? "Start a new customer quotation." : "Invoice management.";
    $("placeholderHeading").textContent = isQuotation ? "New Quotation" : "Invoices";
    $("placeholderDescription").textContent = isQuotation
      ? "Create a new quotation or find an existing quotation."
      : "Create a new invoice or find an existing invoice.";
    $("createRecordButton").textContent = isQuotation ? "＋ Create New Quotation" : "＋ Create New Invoice";
    $("searchRecordButton").textContent = isQuotation ? "⌕ Search Quotations" : "⌕ Search Invoice";
    $("createRecordButton").dataset.recordType = isQuotation ? "quotation" : "invoice";
    $("searchRecordButton").dataset.searchPage = isQuotation ? "Search Quotations" : "Search Invoice";
  }
  document.querySelectorAll(".nav-link").forEach(a=>a.classList.toggle("active",a.dataset.page===page));
  closeMobileMenu();
}
document.querySelectorAll(".nav-link").forEach(a=>a.addEventListener("click",e=>{e.preventDefault();setPage(a.dataset.page);}));
document.querySelectorAll("[data-action]").forEach(b=>b.addEventListener("click",()=>b.dataset.action==="New Invoice"?openInvoiceForm():setPage(b.dataset.action)));
document.querySelectorAll("[data-open]").forEach(b=>b.addEventListener("click",()=>setPage(b.dataset.open)));

function configureSearch(){
  const configs={
    quotation:{title:"Search Quotations",label:"Search Quotations",placeholder:"Search Quotation ID...",hint:"Type any letter or number from a quotation reference. Matching quotations appear as you type.",eyebrow:"QUOTATION LOOKUP"},
    invoice:{title:"Search Invoice",label:"Search Invoice",placeholder:"Search Invoice ID...",hint:"Type any letter or number from an invoice reference. Matching invoices appear as you type.",eyebrow:"INVOICE LOOKUP"},
    customer:{title:"Search Customers",label:"Search Customers",placeholder:"Search Customer Name / Phone / ID...",hint:"Search by customer name, phone number or Customer ID. Matching customers appear as you type.",eyebrow:"CUSTOMER LOOKUP"}
  };
  const c=configs[currentSearchType];
  $("searchTitle").textContent=c.title;$("searchLabel").textContent=c.label;$("recordSearch").placeholder=c.placeholder;$("searchHint").textContent=c.hint;$("searchEyebrow").textContent=c.eyebrow;
  $("recordSearch").value="";$("searchResults").innerHTML="";$("customerDetail").classList.add("hidden");$("recordSearch").focus();
}
let searchDebounceTimer = null;
let searchRequestVersion = 0;

// Search list: every query is sent to the existing Cloudflare D1 /api/search endpoint.
$("recordSearch").addEventListener("input", () => {
  clearTimeout(searchDebounceTimer);
  searchDebounceTimer = setTimeout(renderSearch, 250);
});

async function renderSearch(){
  const requestVersion = ++searchRequestVersion;
  const q=$("recordSearch").value.trim(),host=$("searchResults");
  $("customerDetail").classList.add("hidden");
  if(!q){host.innerHTML='<div class="empty-result">Start typing to search records.</div>';return;}
  host.innerHTML='<div class="empty-result">Searching database...</div>';
  try {
    const data=await api(`/search?type=${encodeURIComponent(currentSearchType)}&q=${encodeURIComponent(q)}`);
    if (requestVersion !== searchRequestVersion || q !== $("recordSearch").value.trim()) return;
    const results=data.results||[];
    if(!results.length){host.innerHTML='<div class="empty-result">No matching records found. Try another letter, number or name.</div>';return;}
    host.innerHTML=results.map(r=>`<button class="result-row" data-result-type="${r.type}" data-result-id="${r.id}"><span class="result-main"><strong class="result-title">${escapeHtml(r.display_ref||r.id)}</strong><span class="result-meta">${escapeHtml(r.customer||"")} · ${escapeHtml(r.date||"")}</span></span><span class="result-side">${r.amount!==null?`<strong class="result-amount">${money(r.amount)}</strong>`:""}<span class="status ${statusClass(r.status||"Draft")}">${escapeHtml(r.status||"")}</span><span>→</span></span></button>`).join("");
    host.querySelectorAll("[data-result-id]").forEach(b=>b.addEventListener("click",()=>openResult(b.dataset.resultType,b.dataset.resultId)));
  } catch(err){
    if (requestVersion !== searchRequestVersion) return;
    host.innerHTML=`<div class="empty-result">${escapeHtml(err.message)}</div>`;
  }
}
function customerById(id){return customers.find(c=>c.id===id)||{name:"Customer",id:"",phone:"",address:"",email:""};}
function escapeHtml(value){return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
async function api(path, options={}){
  const token=sessionStorage.getItem("gis_admin_token");
  if(!token){window.location.replace("index.html");throw new Error("Please sign in.");}
  const response=await fetch(`${API_BASE}${path}`,{...options,headers:{"Content-Type":"application/json","Authorization":`Bearer ${token}`,...(options.headers||{})}});
  const body=await response.json().catch(()=>({error:"Invalid API response"}));
  if(response.status===401){sessionStorage.removeItem("gis_admin_token");window.location.replace("index.html");}
  if(!response.ok) {
    const error = new Error(body.error||`Request failed (${response.status})`);
    error.status = response.status;
    error.data = body;
    throw error;
  }
  return body;
}
function statusClass(status){return status.toLowerCase()==="approved"?"approved":status.toLowerCase()==="completed"?"completed":"pending";}
async function openResult(type,id){
  if(type==="quotation" && /^GISCQ\d{6}\//.test(String(id))){
    try {
      const found=await api(`/search?type=quotation&q=${encodeURIComponent(id)}`);
      const match=(found.results||[]).find(item=>item.display_ref===id || item.id===id || item.historical_ref===id);
      if(match) id=match.id;
    } catch(resolveError) {
      showToast("Quotation search failed: "+resolveError.message);
      return;
    }
  }
  if(type==="customer"){showCustomer(id);return;}
  try {
    const data=await api(`/${type==='quotation'?'quotations':'invoices'}/${encodeURIComponent(id)}`);
    const record=type==='quotation'?data.quotation:data.invoice;
    const items=data.items||[];
    // The detail panel lives inside the Search Quotations page.
    // Switch to that page before rendering, otherwise a dashboard click
    // writes the detail into a hidden parent and nothing appears.
    if(type==="quotation") setPage("Search Quotations");
    else setPage("Search Invoice");
    const host=$("customerDetail");
    let linkedInvoiceId = null;
    if(type==='quotation') {
      const linked = await api(`/search?type=invoice&q=${encodeURIComponent(record.id)}`);
      linkedInvoiceId = (linked.results||[]).find(item => item.quotation_id===record.id)?.id || null;
    }
    const canInvoice=type==='quotation' && !linkedInvoiceId;
    const quotationActions=type==='quotation'
      ? (linkedInvoiceId
        ? `<div class="placeholder-actions"><button class="gold-button" id="openLinkedInvoiceButton" data-invoice-id="${escapeHtml(linkedInvoiceId)}" type="button">Open Existing Invoice</button></div>`
        : `<div class="placeholder-actions"><button class="gold-button" id="convertInvoiceButton" data-quotation-id="${escapeHtml(record.id)}" type="button">Create Invoice from this Quotation</button></div>`)
      : '';
    const quotationPdfAction=type==='quotation'?`<div class="placeholder-actions"><button class="gold-button" id="printQuotationButton" type="button">Save Quotation PDF</button><button class="outline-button" id="whatsappQuotationButton" type="button">Share via WhatsApp</button></div>`:'';
    const invoiceActions=type==='invoice'?`<div class="placeholder-actions"><button class="gold-button" id="printInvoiceButton" type="button">Print / Save Invoice PDF</button><button class="outline-button" id="whatsappInvoiceButton" type="button">Share via WhatsApp</button></div>`:'';
    host.innerHTML=`<div class="detail-top"><div><p class="eyebrow">${type==='quotation'?'QUOTATION DETAILS':'INVOICE DETAILS'}</p><h2 class="detail-title">${escapeHtml(record.display_ref||record.id)}</h2><div class="detail-meta">Customer: ${escapeHtml(record.customer_name)}<br>Phone: ${escapeHtml(record.phone||'')}<br>Date: ${escapeHtml(record.quotation_date||record.invoice_date||'')}<br>Status: ${escapeHtml(record.status)}${type==='invoice'?`<br>Quotation Ref: ${escapeHtml(record.quotation_ref||record.quotation_id||'—')}`:''}${type==='quotation'&&record.historical_ref?`<br>Previous Reference: ${escapeHtml(record.historical_ref)}`:''}</div></div><strong>${money(record.total)}</strong></div><div class="detail-block"><h3>ITEMS (${items.length})</h3>${items.map(x=>`<div class="mini-record"><strong>${escapeHtml(x.description)}</strong><span>${x.qty} × ${money(x.rate)} = ${money(x.amount)}</span></div>`).join('')||'<p class="detail-meta">No items.</p>'}</div><div class="detail-meta" style="margin-top:12px">Subtotal: ${money(record.subtotal)} · Discount: ${money(record.discount)} · Advance: ${money(record.advance)} · Balance: ${money(record.balance)}</div>${quotationActions}${quotationPdfAction}${invoiceActions}`;
    if(type==='quotation'){
      const printButton=$('printQuotationButton');
      printButton.addEventListener('click',()=>printQuotationDocument(record,items));
      const whatsappButton=$('whatsappQuotationButton');
      whatsappButton.addEventListener('click',()=>shareDocumentViaWhatsApp('quotation',record,items));
    }
    if(type==='invoice'){
      const printButton=$('printInvoiceButton');
      printButton.addEventListener('click',()=>printInvoiceDocument(record,items));
      const whatsappButton=$('whatsappInvoiceButton');
      whatsappButton.addEventListener('click',()=>shareDocumentViaWhatsApp('invoice',record,items));
    }
    host.classList.remove('hidden');host.scrollIntoView({behavior:'smooth',block:'nearest'});
  } catch(err){showToast(err.message);}
}
async function loadHtml2Pdf(){
  if(window.html2pdf) return window.html2pdf;
  if(window.__gisHtml2PdfLoading) return window.__gisHtml2PdfLoading;
  window.__gisHtml2PdfLoading=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
    script.onload=()=>resolve(window.html2pdf);
    script.onerror=()=>reject(new Error('PDF generator could not be loaded. Check your internet connection.'));
    document.head.appendChild(script);
  });
  return window.__gisHtml2PdfLoading;
}

function whatsappPhone(quotation){
  const digits=String(quotation.phone||'').replace(/\D/g,'');
  if(!digits) return '';
  if(digits.startsWith('00')) return digits.slice(2);
  if(digits.startsWith('0')) return '94'+digits.slice(1);
  if(digits.startsWith('94')) return digits;
  if(digits.length===9) return '94'+digits;
  return digits;
}

async function shareDocumentViaWhatsApp(type, record, items){
  const button=$(type==='quotation'?'whatsappQuotationButton':'whatsappInvoiceButton');
  if(button){button.disabled=true;button.textContent='Preparing PDF…';}
  let frame;
  try{
    const html2pdf=await loadHtml2Pdf();
    frame=document.createElement('iframe');
    frame.style.cssText='position:fixed;left:-10000px;top:0;width:1000px;height:1400px;border:0;';
    document.body.appendChild(frame);
    const html=(type==='quotation'?buildQuotationHtml(record,items):buildInvoiceHtml(record,items))
      .replace(/<div class="no-print"[\s\S]*?<\/div>\s*<\/main>/,'</main>')
      .replace(/<script>[\s\S]*?<\/script>/g,'');
    frame.contentDocument.open();frame.contentDocument.write(html);frame.contentDocument.close();
    const images=[...frame.contentDocument.images];
    await Promise.all(images.map(img=>img.complete?Promise.resolve():new Promise(resolve=>{img.onload=resolve;img.onerror=resolve;})));
    await new Promise(resolve=>setTimeout(resolve,250));
    const ref=String(record.display_ref||record.id||type).replace(/[^a-z0-9_-]/gi,'_');
    const filename=`GIS-${type==='quotation'?'Quotation':'Invoice'}-${ref}.pdf`;
    const pdfBlob=await html2pdf().set({
      margin:[10,10,10,10],filename,
      image:{type:'jpeg',quality:0.96},html2canvas:{scale:2,useCORS:true,logging:false},
      jsPDF:{unit:'mm',format:'a4',orientation:'portrait'}
    }).from(frame.contentDocument.querySelector('.sheet')).outputPdf('blob');
    frame.remove();frame=null;
    const file=new File([pdfBlob],filename,{type:'application/pdf'});
    const message=`Hello, please find your ${type} from GIS Curtain Décor. Thank you.`;
    if(navigator.share && navigator.canShare && navigator.canShare({files:[file]})){
      await navigator.share({files:[file],title:`GIS Curtain Décor ${type==='quotation'?'Quotation':'Invoice'}`,text:message});
      showToast('Share menu opened. Select WhatsApp and the customer chat.');
      return;
    }
    const url=URL.createObjectURL(pdfBlob);
    const a=document.createElement('a');a.href=url;a.download=file.name;document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    const phone=whatsappPhone(record);
    const waUrl=phone?`https://wa.me/${phone}?text=${encodeURIComponent(message)}`:`https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;
    window.open(waUrl,'_blank','noopener,noreferrer');
    showToast('PDF downloaded. Attach it in the WhatsApp chat.');
  }catch(error){
    showToast(error.message||`Could not prepare the ${type} PDF.`);
  }finally{
    if(frame)frame.remove();
    if(button){button.disabled=false;button.textContent='Share via WhatsApp';}
  }
}

function buildQuotationHtml(quotation, items){
  const logoUrl=new URL('assets/gis-curtain-icon.png',window.location.href).href;
  const itemRows=items.map((item,index)=>`<tr><td class="center">${String(index+1).padStart(2,'0')}.</td><td>${escapeHtml(item.description)}</td><td class="center">${escapeHtml(item.qty)}</td><td class="num">${money(item.rate)}</td><td class="num">${money(item.amount)}</td></tr>`).join('');
  const dateValue=quotation.quotation_date||'';
  const dateParts=dateValue.includes('-')?dateValue.split('-'):[];
  const displayDate=dateParts.length===3?`${dateParts[2]}/${dateParts[1]}/${dateParts[0]}`:dateValue;
  const notes=quotation.notes?`<section class="notes"><strong>Notes:</strong><p>${escapeHtml(quotation.notes).replace(/\n/g,'<br>')}</p></section>`:'';
  const termsText=quotation.terms||'Validity: 07 Days\nPayment: 40% in Advance and the balance upon delivery & installation.';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(quotation.display_ref||quotation.id)} - Quotation</title><style>
    *{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#171717;margin:0;padding:24px;font-size:13px;background:#fff}.sheet{max-width:850px;margin:0 auto}.header{text-align:center;position:relative;padding:2px 0 15px;border-bottom:1px solid #777}.logo{position:absolute;left:12px;top:2px;width:92px;height:112px;object-fit:contain}.brand{margin-left:95px}.brand{position:relative;padding-left:82px}.invoice-logo{position:absolute;left:0;top:0;width:68px;height:68px;object-fit:contain}.brand h1{font-family:Arial,sans-serif;font-size:27px;color:#142b80;margin:2px 0 4px;letter-spacing:.5px}.brand p{margin:2px 0;color:#172b78;font-size:13px}.brand .hotline{font-weight:bold}.doc-title{text-align:right;font-size:30px;margin:8px 22px 14px}.meta{display:flex;justify-content:space-between;gap:20px;margin:0 4px 22px;font-size:14px}.meta .to{min-width:48%}.meta .ref{text-align:left;line-height:1.65}.subject{font-weight:bold;text-decoration:underline;font-size:16px;margin:0 4px 7px}.items{width:100%;border-collapse:collapse;table-layout:fixed}.items th,.items td{border:1px solid #555;padding:8px 7px}.items th{text-align:center;font-weight:bold;background:#f7f7f7}.items th:nth-child(1){width:7%}.items th:nth-child(2){width:47%}.items th:nth-child(3){width:12%}.items th:nth-child(4){width:16%}.items th:nth-child(5){width:18%}.center{text-align:center}.num{text-align:right;white-space:nowrap}.totals{width:100%;border-collapse:collapse}.totals td{border:1px solid #555;padding:5px 8px}.totals td:first-child{text-align:right;font-weight:bold;width:78%}.totals td:last-child{text-align:right;width:22%}.totals .grand{font-weight:bold;font-size:15px}.terms{margin-top:18px}.terms h3{font-size:14px;margin:0 0 5px}.terms p{margin:3px 0 3px 22px;line-height:1.5;white-space:pre-line}.bank-title{margin:18px 4px 7px}.bank-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin:0 4px}.bank{line-height:1.55}.bank h4{text-align:center;margin:0 0 5px}.bank strong{font-weight:bold}.bank+ .bank{border-left:1px solid #aaa;padding-left:18px}.thanks{margin:28px 4px 22px}.signature{margin:0 4px 22px;line-height:1.5}.signature strong{display:block;margin-left:14px}.footer{text-align:center;color:#172b78;font-weight:bold;margin:25px 0 0;font-size:13px}.footer a{display:inline-block;margin-top:7px;color:#172b78;font-family:Arial,sans-serif;font-weight:normal}.notes{margin-top:12px}@page{size:A4;margin:12mm}@media print{body{padding:0}.sheet{max-width:none}.no-print{display:none!important}}
  </style></head><body><main class="sheet">
    <header class="header"><img class="logo" src="${logoUrl}" alt="GIS Curtain Décor logo"><div class="brand"><h1>GIS CURTAIN DÉCOR</h1><p># 627/C, Panagoda, Homagama.</p><p>Branch: Balagolla, Kandy.</p><p>Email: giscurtains@gmail.com</p><p class="hotline">Hotline: 0703 633319&nbsp;&nbsp; Mobile: 0762 609695</p></div></header>
    <div class="doc-title">Quotation</div>
    <div class="meta"><div class="to">To: <strong>${escapeHtml(quotation.customer_name||'')}</strong><br>${escapeHtml(quotation.phone||'')}</div><div class="ref">Date: ${escapeHtml(displayDate)}<br>Ref. No: ${escapeHtml(quotation.display_ref||quotation.id)}</div></div>
    <div class="subject">Supply, Delivery &amp; Installation of Curtain Décor</div>
    <table class="items"><thead><tr><th>S/N</th><th>Description</th><th>QTY</th><th>Rate LKR</th><th>Total LKR</th></tr></thead><tbody>${itemRows}</tbody></table>
    <table class="totals"><tr><td>Subtotal</td><td>${money(quotation.subtotal)}</td></tr><tr><td>Discount</td><td>${money(quotation.discount)}</td></tr><tr class="grand"><td>Net Total</td><td>${money(quotation.total)}</td></tr><tr><td>Advance Paid</td><td>${money(quotation.advance)}</td></tr><tr class="grand"><td>Balance to be Paid</td><td>${money(quotation.balance)}</td></tr></table>
    <section class="terms"><h3>Terms &amp; Conditions:</h3><p>${escapeHtml(termsText)}</p></section>${notes}
    <div class="bank-title"><strong>Payment Details for CHEQUE &amp; ONLINE Transfers:</strong></div>
    <div class="bank-grid"><div class="bank"><h4>01</h4>Bank: National Development Bank (NDB)<br>Acc. Name: <strong>GIS Curtain Emporium</strong><br>Acc. No: LKR 101001010698 / Current Account<br>Branch: Homagama</div><div class="bank"><h4>02</h4>Bank: People’s Bank<br>Acc. Name: <strong>GIS Curtain Emporium</strong><br>Acc. No: 335100170023108 / Current Account<br>Branch: Nugegoda City</div></div>
    <div class="thanks">Thanking You.</div><div class="signature">Ishan Pathirathna<strong>Proprietor</strong></div>
    <footer class="footer">“BRINGING INTERIORS TO LIFE, YOUR THOUGHTS OUR DESIGN”<br><a href="https://giscurtaindecor.lk/" target="_blank" rel="noopener">Visit our Website</a></footer>
    <div class="no-print" style="text-align:center;margin-top:22px"><button onclick="window.print()" style="padding:11px 24px;background:#172b78;color:#fff;border:0;border-radius:4px;cursor:pointer">Print / Save as PDF</button></div>
  </main><script>window.addEventListener('load',()=>setTimeout(()=>window.print(),450));</script></body></html>`;
}

function printQuotationDocument(quotation, items){
  const win=window.open('', '_blank', 'width=1000,height=800');
  if(!win){showToast('Please allow pop-ups to save the quotation PDF.');return;}
  win.document.open();
  win.document.write(buildQuotationHtml(quotation,items));
  win.document.close();
}

function buildInvoiceHtml(invoice, items){
  const logoUrl=new URL("assets/gis-curtain-icon.png",window.location.href).href;
  const itemRows=items.map((item,index)=>`<tr><td>${index+1}</td><td>${escapeHtml(item.description)}</td><td class="num">${Number(item.qty).toLocaleString('en-US')}</td><td class="num">${money(item.rate)}</td><td class="num">${money(item.amount)}</td></tr>`).join('');
  const notes=invoice.notes?`<section><h3>Notes</h3><p>${escapeHtml(invoice.notes).replace(/\n/g,'<br>')}</p></section>`:'';
  const terms=invoice.terms?`<section><h3>Terms &amp; Conditions</h3><p>${escapeHtml(invoice.terms).replace(/\n/g,'<br>')}</p></section>`:'';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(invoice.display_ref||invoice.id)}</title><style>
    *{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#24231f;margin:0;padding:36px;font-size:12px}.sheet{max-width:800px;margin:auto}.head{display:flex;justify-content:space-between;gap:20px;border-bottom:3px solid #b88b43;padding-bottom:20px}.brand{position:relative;padding-left:82px}.invoice-logo{position:absolute;left:0;top:0;width:68px;height:68px;object-fit:contain}.brand h1{font-family:Arial,sans-serif;font-size:27px;margin:0 0 6px}.brand p,.meta p{margin:4px 0;color:#666}.tag{text-align:right}.tag h2{font-size:26px;letter-spacing:3px;margin:0;color:#b88b43}.tag p{margin:6px 0}.parties{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin:26px 0}.parties h3,section h3{font-size:10px;letter-spacing:1.5px;color:#9b7438;text-transform:uppercase}.parties p{margin:5px 0}.items{width:100%;border-collapse:collapse;margin-top:12px}.items th{background:#292821;color:white;text-align:left;padding:11px 9px;font-size:10px}.items td{padding:11px 9px;border-bottom:1px solid #e8e3da}.num{text-align:right;white-space:nowrap}.totals{width:300px;margin:20px 0 0 auto}.totals div{display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #eee}.totals .grand{font-size:16px;font-weight:bold;border-top:2px solid #b88b43;margin-top:5px;padding-top:12px}.totals .balance{font-size:14px;font-weight:bold;color:#946d31}.notes{display:grid;grid-template-columns:1fr 1fr;gap:22px;margin-top:26px}.notes section{border-top:1px solid #e7e1d7;padding-top:10px}.notes p{line-height:1.55;white-space:normal}.footer{border-top:1px solid #ddd;margin-top:35px;padding-top:14px;text-align:center;color:#777;font-size:10px}.footer strong{display:block;color:#333;letter-spacing:1px;margin-bottom:5px}@media print{body{padding:0}.sheet{max-width:none}.no-print{display:none!important}}
  </style></head><body><main class="sheet"><header class="head"><div class="brand"><img class="invoice-logo" src="${logoUrl}" alt="GIS Curtain Décor"><h1>GIS CURTAIN DÉCOR</h1><p>Bringing interiors to life, your thoughts our design</p><p>Hotline: 0703 633319 · Mobile: 0762 609695</p><p>Email: giscurtains@gmail.com</p></div><div class="tag"><h2>INVOICE</h2><p><strong>${escapeHtml(invoice.display_ref||invoice.id)}</strong></p><p>Date: ${escapeHtml(invoice.invoice_date||'')}</p><p>Status: ${escapeHtml(invoice.status||'Issued')}</p></div></header><div class="parties"><div><h3>Bill To</h3><p><strong>${escapeHtml(invoice.customer_name||'')}</strong></p><p>${escapeHtml(invoice.phone||'')}</p>${invoice.second_phone?`<p>${escapeHtml(invoice.second_phone)}</p>`:''}</div><div><h3>Reference</h3><p>Quotation: ${escapeHtml(invoice.quotation_ref||invoice.quotation_id||'—')}</p><p>Customer ID: ${escapeHtml(invoice.customer_id||'—')}</p></div></div><table class="items"><thead><tr><th>#</th><th>Description</th><th class="num">Qty</th><th class="num">Rate (LKR)</th><th class="num">Amount (LKR)</th></tr></thead><tbody>${itemRows}</tbody></table><div class="totals"><div><span>Subtotal</span><strong>${money(invoice.subtotal)}</strong></div><div><span>Discount</span><strong>${money(invoice.discount)}</strong></div><div><span>Total</span><strong>${money(invoice.total)}</strong></div><div><span>Advance Paid</span><strong>${money(invoice.advance)}</strong></div><div class="balance"><span>Balance Due</span><strong>${money(invoice.balance)}</strong></div></div><div class="notes">${notes}${terms}</div><footer class="footer"><strong>GIS CURTAIN DÉCOR</strong>Thank you for your business.<br><a href="https://giscurtaindecor.lk/" target="_blank" rel="noopener">Visit our Website</a></footer><div class="no-print" style="text-align:center;margin-top:25px"><button onclick="window.print()" style="padding:12px 24px;background:#b88b43;color:#fff;border:0;border-radius:6px;cursor:pointer">Print / Save Invoice PDF</button></div></main><script>window.addEventListener('load',()=>setTimeout(()=>window.print(),350));</script></body></html>`;
}
function printInvoiceDocument(invoice, items){
  const win=window.open('', '_blank', 'width=900,height=700');
  if(!win){showToast('Please allow pop-ups to print the invoice.');return;}
  win.document.open();win.document.write(buildInvoiceHtml(invoice,items));win.document.close();
}

async function showCustomer(id){
  const box=$("customerDetail");
  try{
    const data=await api(`/customers/${encodeURIComponent(id)}`),c=data.customer,qs=data.quotations||[],ins=data.invoices||[];
    const qRows=qs.length?qs.map(q=>`<div class="mini-record"><strong>${escapeHtml(q.id)}</strong><span>${money(q.total)} · ${escapeHtml(q.status)}</span></div>`).join(""):'<p class="detail-meta">No quotations found.</p>';
    const iRows=ins.length?ins.map(i=>`<div class="mini-record"><strong>${escapeHtml(i.id)}</strong><span>${money(i.total)}</span></div>`).join(""):'<p class="detail-meta">No invoices found.</p>';
    box.innerHTML=`<div class="detail-top"><div><p class="eyebrow">CUSTOMER PROFILE</p><h2 class="detail-title">${escapeHtml(c.name)}</h2><div class="detail-meta">Customer ID: ${escapeHtml(c.id)}<br>Phone: ${escapeHtml(c.phone||"")}<br>Additional Phone: ${escapeHtml(c.second_phone||"")}</div></div><span class="status approved">Customer</span></div><div class="detail-columns"><div class="detail-block"><h3>QUOTATIONS (${qs.length})</h3>${qRows}</div><div class="detail-block"><h3>INVOICES (${ins.length})</h3>${iRows}</div></div>`;
    box.classList.remove("hidden");box.scrollIntoView({behavior:"smooth",block:"nearest"});
  }catch(err){showToast(err.message);}
}
function renderMonthlyChart(rows){
  const plot=$("monthlyChartPlot"); if(!plot)return;
  const now=new Date(); const months=[];
  for(let i=5;i>=0;i--){const d=new Date(now.getFullYear(),now.getMonth()-i,1);const key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;months.push({key,label:d.toLocaleDateString('en',{month:'short'})});}
  const map=new Map((rows||[]).map(x=>[x.month,Number(x.count)||0]));
  const values=months.map(m=>map.get(m.key)||0); const max=Math.max(5,...values); const axisMax=Math.max(10,Math.ceil(max/10)*10);
  const labels=$("chartYLabels"); if(labels)labels.innerHTML=`<span>${axisMax}</span><span>${Math.round(axisMax*2/3)}</span><span>${Math.round(axisMax/3)}</span><span>0</span>`;
  plot.innerHTML='<div class="grid-line line-30"></div><div class="grid-line line-20"></div><div class="grid-line line-10"></div><div class="grid-line line-0"></div>'+months.map((m,i)=>`<div class="bar-group ${i===5?'current':''}" title="${values[i]} quotations"><i style="--bar:${values[i]===0?0:Math.max(3,values[i]/axisMax*100)}%"></i><span>${m.label}</span></div>`).join('');
  $("overviewPeriod").textContent='Last 6 months · Live';
}
async function renderRecent(){
  try{
    const data=await api('/dashboard');
    customers=data.customers||[];quotations=data.recentQuotations||[];invoices=data.invoices||[];
    $("recentQuotationRows").innerHTML=quotations.slice(0,4).map(q=>`<tr class="quotation-select-row" data-result-type="quotation" data-result-id="${escapeHtml(q.id)}" data-display-ref="${escapeHtml(q.display_ref||q.id)}" tabindex="0" role="button" aria-label="Open quotation ${escapeHtml(q.id)}" title="Click to open this quotation"><td class="ref-cell"><button class="quotation-open-link" type="button" data-open-quotation="${escapeHtml(q.id)}">${escapeHtml(q.display_ref||q.id)}</button></td><td>${escapeHtml(q.customer_name||"")}</td><td>${escapeHtml(q.date||"")}</td><td class="amount-cell">${money(q.total)}</td><td>${q.status==='Invoiced'&&q.invoice_display_ref?`<span class="status ${statusClass(q.status)}">${escapeHtml(q.invoice_display_ref)}</span>`:`<span class="status ${statusClass(q.status)}">${escapeHtml(q.status)}</span>`}</td></tr>`).join("") || '<tr><td colspan="5" class="empty-result">No quotations saved yet.</td></tr>';
    const quotationRows=$("recentQuotationRows").querySelectorAll("tr[data-result-id]");
    quotationRows.forEach(row=>{
      const open=()=>openResult("quotation",row.dataset.resultId);
      row.addEventListener("click",event=>{event.preventDefault();open();});
      row.addEventListener("keydown",event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();open();}});
      row.querySelector("[data-open-quotation]")?.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();open();});
    });
    $("quotationCount").textContent=data.quotationCount||0;$("invoiceCount").textContent=data.invoiceCount||0;
    $("customerCount").textContent=data.customerCount||0;$("pendingCount").textContent=data.pendingCount||0;
    renderMonthlyChart(data.monthlyActivity||[]);
  }catch(err){
    $("recentQuotationRows").innerHTML='<tr><td colspan="5" class="empty-result">Database connection failed. Check the Worker API URL and deployment.</td></tr>';
    ["quotationCount","invoiceCount","customerCount","pendingCount"].forEach(id=>$(id).textContent="—");
    console.error(err);showToast(`Database connection: ${err.message}`);
  }
}
async function renderNewQuotationRecords(){
  const host=$("invoiceRecords"); if(!host)return;
  host.innerHTML='<div class="empty-result">Loading quotations from database...</div>';
  try{
    const data=await api('/dashboard');
    const rows=(data.recentQuotations||[]).slice(0,50);
    host.innerHTML=rows.length?rows.map(q=>`<button class="result-row" data-result-type="quotation" data-result-id="${escapeHtml(q.id)}"><span class="result-main"><strong class="result-title">${escapeHtml(q.display_ref||q.id)}</strong><span class="result-meta">QUOTATION · ${escapeHtml(q.customer_name||'')} · ${escapeHtml(q.date||'')}</span></span><span class="result-side"><strong class="result-amount">${money(q.total)}</strong><span class="status ${statusClass(q.status||'Draft')}">${escapeHtml(q.status||'Draft')}</span><span>→</span></span></button>`).join(''):'<div class="empty-result">No quotations found in Cloudflare D1.</div>';
    host.querySelectorAll('[data-result-id]').forEach(b=>b.addEventListener('click',()=>openResult('quotation',b.dataset.resultId)));
  }catch(err){host.innerHTML=`<div class="empty-result">${escapeHtml(err.message)}</div>`;}
}
async function renderInvoices(){
  const host=$("invoiceRecords"); if(!host)return;
  host.innerHTML='<div class="empty-result">Loading invoices from database...</div>';
  try{
    const data=await api('/dashboard'); const list=data.invoices||[];
    host.innerHTML=list.length?list.map(i=>`<button class="result-row" data-result-type="invoice" data-result-id="${escapeHtml(i.id)}"><span class="result-main"><strong class="result-title">${escapeHtml(i.display_ref||i.id)}</strong><span class="result-meta">${escapeHtml(i.customer_name||'')} · ${escapeHtml(i.date||'')}</span></span><span class="result-side"><strong class="result-amount">${money(i.total)}</strong><span class="status ${statusClass(i.status||'Issued')}">${escapeHtml(i.status||'Issued')}</span><span>→</span></span></button>`).join(''):'<div class="empty-result">No invoices found in Cloudflare D1.</div>';
    host.querySelectorAll('[data-result-id]').forEach(b=>b.addEventListener('click',()=>openResult('invoice',b.dataset.resultId)));
  }catch(err){host.innerHTML=`<div class="empty-result">${escapeHtml(err.message)}</div>`;}
}
const now=new Date();
$("todayLabel").textContent=now.toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"});
$("fullDate").textContent=now.toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric"});
renderRecent();
window.addEventListener("resize",()=>{if(innerWidth>760)closeMobileMenu();});

// The two action buttons on each page route to the relevant next step.
// Creation forms are placeholders until their full workflows are implemented.
document.addEventListener("click", event => {
  const createButton = event.target.closest("#createRecordButton");
  const searchButton = event.target.closest("#searchRecordButton");
  if (createButton) {
    const type = createButton.dataset.recordType;
    if(type === "quotation"){openQuotationForm();}
    else{openInvoiceForm();}
  }
  if (searchButton) setPage(searchButton.dataset.searchPage);
});

// Header quick-search: submit the entered text to the matching full search page.
document.querySelectorAll(".header-search-form").forEach(form => {
  form.addEventListener("submit", event => {
    event.preventDefault();
    const input = form.querySelector("input");
    const query = input.value.trim();
    const type = form.dataset.searchType;
    const targetPage = type === "quotation" ? "Search Quotations" :
      type === "invoice" ? "Search Invoice" : "Search Customers";
    setPage(targetPage);
    $("recordSearch").value = query;
    renderSearch();
    $("recordSearch").focus();
  });
});



// Standalone invoice form: same customer/items/totals workflow as a quotation.
function openInvoiceForm(){
  $("iCustomerName").value="";$("iPhone").value="";$("iSecondPhone").value="";
  $("iCustomerId").value="";$("iAddPhone").checked=false;$("iSecondPhoneWrap").classList.add("hidden");
  $("iDiscount").value="0";$("iAdvance").value="0";$("iNotes").value="";$("iTerms").value="";
  $("invoiceItems").innerHTML="";addInvoiceItem();calculateInvoice();setPage("Create Invoice");
}
function addInvoiceItem(){
  const tr=document.createElement("tr");
  tr.innerHTML=`<td><input class="item-description" placeholder="Enter item description" required></td>
    <td><input class="item-qty" type="number" min="0" step="0.01" value="1"></td>
    <td><input class="item-rate" type="number" min="0" step="0.01" value="0"></td>
    <td class="item-amount">Rs. 0.00</td><td><button type="button" class="remove-item" aria-label="Remove item">×</button></td>`;
  $("invoiceItems").appendChild(tr);
  tr.querySelectorAll("input").forEach(el=>el.addEventListener("input",calculateInvoice));
  tr.querySelector(".remove-item").addEventListener("click",()=>{tr.remove();calculateInvoice();});
  calculateInvoice();
}
function readInvoiceRows(){
  return [...$("invoiceItems").querySelectorAll("tr")].map(tr=>({
    description:tr.querySelector(".item-description").value,
    qty:Number(tr.querySelector(".item-qty").value)||0,
    rate:Number(tr.querySelector(".item-rate").value)||0
  })).map(x=>({...x,amount:x.qty*x.rate}));
}
function calculateInvoice(){
  const rows=readInvoiceRows(),subtotal=rows.reduce((s,x)=>s+x.amount,0);
  const discount=Math.max(0,Number($("iDiscount").value)||0),total=Math.max(0,subtotal-discount);
  const advance=Math.max(0,Number($("iAdvance").value)||0);
  $("iSubtotal").textContent=money(subtotal);$("iFinalTotal").textContent=money(total);
  $("iBalance").textContent=money(Math.max(0,total-advance));
  [...$("invoiceItems").querySelectorAll("tr")].forEach((tr,i)=>tr.querySelector(".item-amount").textContent=money(rows[i]?.amount||0));
}
$("addInvoiceItem").addEventListener("click",addInvoiceItem);
$("iAddPhone").addEventListener("change",e=>$("iSecondPhoneWrap").classList.toggle("hidden",!e.target.checked));
$("iDiscount").addEventListener("input",calculateInvoice);
$("iAdvance").addEventListener("input",calculateInvoice);
$("cancelInvoice").addEventListener("click",()=>setPage("Invoices"));
$("backToInvoices").addEventListener("click",()=>setPage("Invoices"));
$("invoiceForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const name=$("iCustomerName").value.trim(),phone=$("iPhone").value.trim();
  const rows=readInvoiceRows().filter(x=>x.description.trim()&&x.qty>0);
  if(!name||!phone){showToast("Please enter customer name and contact number.");return;}
  if(!rows.length){showToast("Please add at least one valid invoice item.");return;}
  const subtotal=rows.reduce((s,x)=>s+x.amount,0),discount=Math.max(0,Number($("iDiscount").value)||0);
  const total=Math.max(0,subtotal-discount),advance=Math.max(0,Number($("iAdvance").value)||0);
  const payload={customer:{name,phone,secondPhone:$("iSecondPhone").value.trim()},items:rows,subtotal,discount,total,advance,balance:Math.max(0,total-advance),notes:$("iNotes").value,terms:$("iTerms").value};
  const submit=event.submitter;if(submit){submit.disabled=true;submit.dataset.originalText=submit.textContent;submit.textContent="Saving...";}
  try{
    const saved=await api("/invoices",{method:"POST",body:JSON.stringify(payload)});
    $("iCustomerId").value=saved.customerId;
    showToast(`Invoice ${saved.invoiceId} saved to Cloudflare D1.`);
    await renderRecent();await renderInvoices();await openResult("invoice",saved.invoiceId);
  }catch(err){showToast(`Save failed: ${err.message}`);}
  finally{if(submit){submit.disabled=false;submit.textContent=submit.dataset.originalText||"Save Invoice";}}
});

// Quotation form interactions; records are saved to Cloudflare D1.
function openQuotationForm(){
  $("qCustomerName").value="";$("qPhone").value="";$("qSecondPhone").value="";
  $("qCustomerId").value="";$("qAddPhone").checked=false;$("qSecondPhoneWrap").classList.add("hidden");
  $("qDiscount").value="0";$("qAdvance").value="0";$("qNotes").value="";$("qTerms").value="";
  $("quotationItems").innerHTML="";calculateQuotation();
  setPage("Create Quotation");
}
function addQuotationItem(){
  const tr=document.createElement("tr");
  tr.innerHTML=`<td><input class="item-description" placeholder="Enter item description" required></td>
    <td><input class="item-qty" type="number" min="0" step="0.01" value="1"></td>
    <td><input class="item-rate" type="number" min="0" step="0.01" value="0"></td>
    <td class="item-amount">Rs. 0.00</td><td><button type="button" class="remove-item" aria-label="Remove item">×</button></td>`;
  $("quotationItems").appendChild(tr);
  tr.querySelectorAll("input").forEach(el=>el.addEventListener("input",calculateQuotation));
  tr.querySelector(".remove-item").addEventListener("click",()=>{tr.remove();calculateQuotation();});
  calculateQuotation();
}
function readQuotationRows(){
  return [...$("quotationItems").querySelectorAll("tr")].map(tr=>{
    const description=tr.querySelector(".item-description").value;
    const qty=Number(tr.querySelector(".item-qty").value)||0,rate=Number(tr.querySelector(".item-rate").value)||0;
    return {description,qty,rate,amount:qty*rate};
  });
}
function calculateQuotation(){
  const subtotal=readQuotationRows().reduce((s,x)=>s+x.amount,0);
  const discount=Math.max(0,Number($("qDiscount").value)||0);
  const total=Math.max(0,subtotal-discount);
  const advance=Math.max(0,Number($("qAdvance").value)||0);
  $("qSubtotal").textContent=money(subtotal);$("qFinalTotal").textContent=money(total);
  $("qBalance").textContent=money(Math.max(0,total-advance));
  [...$("quotationItems").querySelectorAll("tr")].forEach((tr,i)=>{const r=readQuotationRows()[i];tr.querySelector(".item-amount").textContent=money(r.amount);});
}
$("addQuotationItem").addEventListener("click",addQuotationItem);
$("qAddPhone").addEventListener("change",e=>$("qSecondPhoneWrap").classList.toggle("hidden",!e.target.checked));
$("qDiscount").addEventListener("input",calculateQuotation);
$("qAdvance").addEventListener("input",calculateQuotation);
$("backToQuotations").addEventListener("click",()=>setPage("New Quotation"));
$("cancelQuotation").addEventListener("click",()=>setPage("New Quotation"));
document.addEventListener('click',async event=>{
  const existingButton=event.target.closest('#openLinkedInvoiceButton');
  if(existingButton){
    await openResult('invoice',existingButton.dataset.invoiceId);
    return;
  }
  const button=event.target.closest('#convertInvoiceButton');
  if(!button)return;
  const quotationId=button.dataset.quotationId;
  button.disabled=true;
  button.textContent='Creating invoice...';
  try{
    const result=await api(`/invoices/from-quotation/${encodeURIComponent(quotationId)}`,{method:'POST'});
    showToast(`Invoice ${result.invoiceId} created.`);
    await renderRecent();
    await openResult('invoice',result.invoiceId);
  } catch(err){
    // Handle duplicate conversion safely: open the invoice already linked to this quotation.
    if(err.data?.invoiceId){
      showToast(`මෙම Quotation එකට Invoice එකක් දැනටමත් තිබේ.`);
      await openResult('invoice',err.data.invoiceId);
      return;
    }
    showToast(err.message);
    button.disabled=false;
    button.textContent='Create Invoice from this Quotation';
  }
});

$("quotationForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const name=$("qCustomerName").value.trim(),phone=$("qPhone").value.trim();
  const rows=readQuotationRows().filter(x=>x.description.trim()&&x.qty>0);
  if(!name||!phone){showToast("Please enter customer name and contact number.");return;}
  if(!rows.length){showToast("Please add at least one valid quotation item.");return;}
  const subtotal=rows.reduce((sum,x)=>sum+x.amount,0),discount=Math.max(0,Number($("qDiscount").value)||0);
  const total=Math.max(0,subtotal-discount),advance=Math.max(0,Number($("qAdvance").value)||0);
  const payload={customer:{name,phone,secondPhone:$("qSecondPhone").value.trim()},items:rows,subtotal,discount,total,advance,balance:Math.max(0,total-advance),notes:$("qNotes").value,terms:$("qTerms").value};
  const submit=event.submitter; if(submit){submit.disabled=true;submit.dataset.originalText=submit.textContent;submit.textContent="Saving...";}
  try{
    const saved=await api('/quotations',{method:'POST',body:JSON.stringify(payload)});
    $("qCustomerId").value=saved.customerId;
    showToast(`Draft quotation ${saved.quotationId} saved to Cloudflare D1.`);
    await renderRecent();setPage("New Quotation");
  }catch(err){showToast(`Save failed: ${err.message}`);}
  finally{if(submit){submit.disabled=false;submit.textContent=submit.dataset.originalText||"Save Draft";}}
});
