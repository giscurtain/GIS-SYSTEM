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
    frame.style.cssText='position:fixed;left:-10000px;top:0;width:794px;height:1800px;border:0;';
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
      margin:[8,8,8,8],filename,
      image:{type:'jpeg',quality:0.98},
      html2canvas:{scale:2,useCORS:true,logging:false,windowWidth:794,backgroundColor:'#ffffff'},
      jsPDF:{unit:'mm',format:'a4',orientation:'portrait'},
      pagebreak:{mode:['css','legacy'],avoid:['.head','.parties','.totals','.terms','.bank-title','.bank-grid','.signature','.footer']}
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

function buildDocumentHtml(type, record, items){
  const isQuotation=type==='quotation';
  const title=isQuotation?'QUOTATION':'INVOICE';
  const dateRaw=isQuotation?(record.quotation_date||''):(record.invoice_date||'');
  const dateParts=String(dateRaw).includes('-')?String(dateRaw).split('-'):[];
  const displayDate=dateParts.length===3?`${dateParts[2]}/${dateParts[1]}/${dateParts[0]}`:dateRaw;
  const logoUrl=new URL('assets/gis-curtain-icon.png',window.location.href).href;
  const rows=(items||[]).map((item,index)=>`<tr><td class="center">${String(index+1).padStart(2,'0')}.</td><td>${escapeHtml(item.description||'')}</td><td class="center">${escapeHtml(item.qty??'')}</td><td class="num">${money(item.rate)}</td><td class="num">${money(item.amount)}</td></tr>`).join('');
  const terms=record.terms|| (isQuotation?'Validity: 07 Days\nPayment: 40% in Advance and the balance upon delivery & installation.':'Payment: As agreed with the customer.');
  const notes=record.notes?`<section class="notes"><h3>Notes</h3><p>${escapeHtml(record.notes).replace(/\n/g,'<br>')}</p></section>`:'';
  const extra=isQuotation
    ? `<div class="party"><strong>To:</strong><div>${escapeHtml(record.customer_name||'')}</div><div>${escapeHtml(record.phone||'')}</div>${record.second_phone?`<div>${escapeHtml(record.second_phone)}</div>`:''}</div>`
    : `<div class="party"><strong>Bill To:</strong><div>${escapeHtml(record.customer_name||'')}</div><div>${escapeHtml(record.phone||'')}</div>${record.second_phone?`<div>${escapeHtml(record.second_phone)}</div>`:''}</div>`;
  const reference=isQuotation?'':`<div>Quotation Ref: ${escapeHtml(record.quotation_ref||record.quotation_id||'—')}</div><div>Customer ID: ${escapeHtml(record.customer_id||'—')}</div>`;
  const totals=isQuotation
    ? `<tr><td>Subtotal</td><td>${money(record.subtotal)}</td></tr><tr><td>Installation Charges</td><td>${money(record.installation_charges||0)}</td></tr><tr><td>Transport Charges</td><td>${money(record.transport_charges||0)}</td></tr><tr><td>Discount</td><td>${money(record.discount)}</td></tr><tr class="strong"><td>Grand Total</td><td>${money(record.total)}</td></tr><tr><td>Advance Paid</td><td>${money(record.advance)}</td></tr><tr class="strong"><td>Balance to be Paid</td><td>${money(record.balance)}</td></tr>`
    : `<tr><td>Subtotal</td><td>${money(record.subtotal)}</td></tr><tr><td>Discount</td><td>${money(record.discount)}</td></tr><tr class="strong"><td>Grand Total</td><td>${money(record.total)}</td></tr><tr><td>Advance Paid</td><td>${money(record.advance)}</td></tr><tr class="strong"><td>Balance to be Paid</td><td>${money(record.balance)}</td></tr>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} - ${escapeHtml(record.display_ref||record.id||'')}</title><style>
    *{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#24231f;font-family:Arial,Helvetica,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    body{font-size:9.5px;line-height:1.35}.sheet{width:100%;max-width:194mm;margin:0 auto;padding:0}
    .head{display:flex;align-items:center;gap:5mm;padding:0 0 3mm;border-bottom:1.2px solid #b99754;break-inside:avoid}
    .logo{width:25mm;height:25mm;object-fit:contain;display:block;flex:0 0 25mm}.brand{flex:1;min-width:0}.brand h1{margin:0 0 1mm;color:#172b78;font-family:Georgia,serif;font-size:17px;letter-spacing:.25px;white-space:nowrap}.brand p{margin:.6mm 0;font-size:8.5px}.brand .tagline{margin-top:1mm;color:#172b78;font-weight:bold;font-size:7.5px}
    .docbox{flex:0 0 38mm;text-align:right}.docbox h2{font:normal 20px Georgia,serif;color:#171717;margin:0 0 2mm}.docbox p{margin:.7mm 0;font-size:8.5px;overflow-wrap:anywhere}
    .parties{display:flex;justify-content:space-between;gap:8mm;margin:4mm 0 3mm;break-inside:avoid}.party{font-size:9.5px;line-height:1.4}.party strong{display:block;margin-bottom:.5mm}.reference{text-align:right;font-size:8.5px;line-height:1.5}
    .subject{font-size:10.5px;font-weight:bold;margin:0 0 2mm}.items{width:100%;border-collapse:collapse;table-layout:fixed}.items th{background:#f1eee7;color:#28251f;font-size:8px;letter-spacing:.2px;padding:2mm 1.5mm;border-top:1px solid #b9b3a7;border-bottom:1px solid #b9b3a7}.items td{padding:1.7mm 1.5mm;border-bottom:1px solid #dedbd4;vertical-align:top;overflow-wrap:anywhere;font-size:8.5px}.items th:nth-child(1){width:9%}.items th:nth-child(2){width:43%}.items th:nth-child(3){width:12%}.items th:nth-child(4){width:17%}.items th:nth-child(5){width:19%}.center{text-align:center}.num{text-align:right;white-space:nowrap}
    .totals{width:78mm;margin:3mm 0 0 auto;border-collapse:collapse;break-inside:avoid}.totals td{padding:1.1mm 1.5mm;border-bottom:1px solid #e1ded7;font-size:8.5px}.totals td:first-child{text-align:right;width:62%}.totals td:last-child{text-align:right;white-space:nowrap;width:38%}.totals .strong{font-weight:bold;font-size:9.5px;border-top:1px solid #a89b80}
    .terms,.notes{margin-top:3mm;break-inside:avoid}.terms h3,.notes h3{font-size:9px;margin:0 0 1mm}.terms p,.notes p{margin:0;white-space:pre-line;line-height:1.4;font-size:8.5px}.bank-title{font-weight:bold;margin:3mm 0 1mm;break-after:avoid;font-size:9px}.bank-grid{display:flex;gap:5mm;break-inside:avoid}.bank{flex:1;font-size:8px;line-height:1.45}.bank h4{text-align:center;margin:0 0 1mm}.bank+.bank{border-left:1px solid #c8c1b4;padding-left:5mm}
    .thanks{margin:3mm 0 2mm;font-size:9px}.signature{line-height:1.4;break-inside:avoid;font-size:9px}.signature strong{display:block;margin-left:4mm}.footer{text-align:center;color:#172b78;font-weight:bold;font-size:8px;margin:4mm 0 0;padding-top:2mm;border-top:1px solid #e2ddd2;break-inside:avoid}
    .no-print{text-align:center;margin:8mm 0}.no-print button{padding:10px 20px;background:#b88b43;color:white;border:0;border-radius:4px}
    @page{size:A4 portrait;margin:8mm}@media print{html,body{width:100%;background:#fff}.sheet{max-width:none}.no-print{display:none!important}.head,.parties,.totals,.terms,.bank-grid,.signature,.footer{break-inside:avoid}.items tr,.totals tr{break-inside:avoid}thead{display:table-header-group}}
  </style></head><body><main class="sheet">
    <header class="head"><img class="logo" src="${logoUrl}" alt="GIS Curtain Décor logo"><div class="brand"><h1>GIS CURTAIN DÉCOR</h1><p># 627/C, Panagoda, Homagama.</p><p>Branch: Balagolla, Kandy.</p><p>Email: giscurtains@gmail.com</p><p><strong>Hotline:</strong> 0703 633319 &nbsp; <strong>Mobile:</strong> 0762 609695</p><p class="tagline">BRINGING INTERIORS TO LIFE, YOUR THOUGHTS OUR DESIGN</p></div><div class="docbox"><h2>${title}</h2><p><strong>${escapeHtml(record.display_ref||record.id||'')}</strong></p><p>Date: ${escapeHtml(displayDate)}</p>${!isQuotation?`<p>Status: ${escapeHtml(record.status||'Issued')}</p>`:''}</div></header>
    <section class="parties">${extra}<div class="reference">${reference}</div></section>
    <div class="subject">Supply, Delivery &amp; Installation of Curtain Décor</div>
    <table class="items"><thead><tr><th>S/N</th><th>Description</th><th>QTY</th><th>Rate LKR</th><th>Total LKR</th></tr></thead><tbody>${rows||'<tr><td colspan="5" class="center">No items</td></tr>'}</tbody></table>
    <table class="totals">${totals}</table>
    <section class="terms"><h3>Terms &amp; Conditions:</h3><p>${escapeHtml(terms)}</p></section>${notes}
    <div class="bank-title">Payment Details for CHEQUE &amp; ONLINE Transfers:</div><div class="bank-grid"><div class="bank"><h4>01</h4>Bank: National Development Bank (NDB)<br>Acc. Name: <strong>GIS Curtain Emporium</strong><br>Acc. No: LKR 101001010698 / Current Account<br>Branch: Homagama</div><div class="bank"><h4>02</h4>Bank: People’s Bank<br>Acc. Name: <strong>GIS Curtain Emporium</strong><br>Acc. No: 335100170023108 / Current Account<br>Branch: Nugegoda City</div></div>
    <div class="thanks">Thanking You.</div><div class="signature">Ishan Pathirathna<strong>Proprietor</strong></div>
    <footer class="footer">“BRINGING INTERIORS TO LIFE, YOUR THOUGHTS OUR DESIGN”</footer><div class="no-print"><button onclick="window.print()">Print / Save as PDF</button></div>
  </main><script>window.addEventListener('load',()=>setTimeout(()=>window.print(),350));</script></body></html>`;
}
function buildQuotationHtml(quotation,items){return buildDocumentHtml('quotation',quotation,items);}
function buildInvoiceHtml(invoice,items){return buildDocumentHtml('invoice',invoice,items);}
function printQuotationDocument(quotation,items){
  const win=window.open('','_blank','width=1000,height=800');
  if(!win){showToast('Please allow pop-ups to save the quotation PDF.');return;}
  win.document.open();win.document.write(buildQuotationHtml(quotation,items));win.document.close();
}
function printInvoiceDocument(invoice,items){
  const win=window.open('','_blank','width=1000,height=800');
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
