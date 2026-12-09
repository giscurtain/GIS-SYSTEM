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
  $("addCustomersPage").classList.add("hidden");
  $("customerDetail").classList.add("hidden");
  if(page==="Dashboard"){$("dashboardPage").classList.remove("hidden");}
  else if(page==="Create Quotation"){$("quotationFormPage").classList.remove("hidden");}
  else if(page==="Create Invoice"){
    $("invoiceFormPage").classList.remove("hidden");
    // Always show the first editable invoice item row, matching the quotation form.
    if($("invoiceItems") && $("invoiceItems").children.length===0) addInvoiceItem();
  }
  else if(page==="Add Customers"){
    $("addCustomersPage").classList.remove("hidden");
    renderRecentCustomers();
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
  if(response.status===401){sessionStorage.removeItem("gis_admin_token");document.cookie="gis_admin_token=; Path=/; Max-Age=0; Secure; SameSite=Lax";window.location.replace("index.html");}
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
    const quotationPdfAction=type==='quotation'?`<div class="placeholder-actions"><button class="gold-button" id="printQuotationButton" type="button">Print Quotation</button><button class="outline-button" id="downloadQuotationPdfButton" type="button">Save Quotation PDF</button></div>`:'';
    const invoiceActions=type==='invoice'?`<div class="placeholder-actions"><button class="gold-button" id="printInvoiceButton" type="button">Print / Save Invoice PDF</button><button class="outline-button" id="shareInvoicePdfButton" type="button"><span aria-hidden="true">↗</span> Share PDF</button></div>`:'';
    host.innerHTML=`<div class="detail-top"><div><p class="eyebrow">${type==='quotation'?'QUOTATION DETAILS':'INVOICE DETAILS'}</p><h2 class="detail-title">${escapeHtml(record.display_ref||record.id)}</h2><div class="detail-meta">Customer: ${escapeHtml(record.customer_name)}<br>Phone: ${escapeHtml(record.phone||'')}<br>Date: ${escapeHtml(record.quotation_date||record.invoice_date||'')}<br>Status: ${escapeHtml(record.status)}${type==='invoice'?`<br>Quotation Ref: ${escapeHtml(record.quotation_ref||record.quotation_id||'—')}`:''}${type==='quotation'&&record.historical_ref?`<br>Previous Reference: ${escapeHtml(record.historical_ref)}`:''}</div></div><strong>${money(record.total)}</strong></div><div class="detail-block"><h3>ITEMS (${items.length})</h3>${items.map(x=>`<div class="mini-record"><strong>${escapeHtml(x.description)}</strong><span>${x.qty} × ${money(x.rate)} = ${money(x.amount)}</span></div>`).join('')||'<p class="detail-meta">No items.</p>'}</div><div class="detail-meta" style="margin-top:12px">Subtotal: ${money(record.subtotal)} · Installation: ${money(record.installation_charges)} · Transport: ${money(record.transport_charges)} · Grand Total: ${money(Number(record.subtotal||0)+Number(record.installation_charges||0)+Number(record.transport_charges||0))} · Discount: ${money(record.discount)} · Net Total: ${money(record.total)} · Advance: ${money(record.advance)} · Balance: ${money(record.balance)}</div>${quotationActions}${quotationPdfAction}${invoiceActions}`;
    if(type==='quotation'){
      const printButton=$('printQuotationButton');
      printButton.addEventListener('click',()=>printQuotationDocument(record,items));
      const downloadButton=$('downloadQuotationPdfButton');
      downloadButton.addEventListener('click',()=>downloadQuotationPdf(record,items));
    }
    if(type==='invoice'){
      const printButton=$('printInvoiceButton');
      printButton.addEventListener('click',()=>printInvoiceDocument(record,items));
      const shareButton=$('shareInvoicePdfButton');
      shareButton.addEventListener('click',()=>shareDocumentPdf('invoice',record,items));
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


async function downloadQuotationPdf(quotation,items){
  const button=$('downloadQuotationPdfButton');
  const originalText=button?.textContent||'Save Quotation PDF';
  if(button){button.disabled=true;button.textContent='Preparing PDF…';}
  let frame;
  try{
    const html2pdf=await loadHtml2Pdf();
    frame=document.createElement('iframe');
    frame.style.cssText='position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;';
    document.body.appendChild(frame);
    const html=await buildQuotationHtml(quotation,items);
    const printableHtml=html.replace(/<div class="no-print"[\s\S]*?<\/div>\s*<\/main>/,'</main>').replace(/<script>[\s\S]*?<\/script>/g,'');
    frame.contentDocument.open();
    frame.contentDocument.write(printableHtml);
    frame.contentDocument.close();

    // Render the original quotation template at a fixed A4 portrait size.
    // This prevents html2canvas from capturing a wider screen-sized layout
    // and splitting/cropping it across PDF pages.
    const pageStyle=frame.contentDocument.createElement('style');
    pageStyle.textContent='@media screen { html,body{width:210mm!important;margin:0!important;padding:0!important;background:#fff!important;} .sheet{box-sizing:border-box!important;position:relative!important;width:210mm!important;height:297mm!important;min-height:297mm!important;margin:0!important;padding:5mm 5mm 17mm!important;box-shadow:none!important;} .no-print{display:none!important;} }';
    frame.contentDocument.head.appendChild(pageStyle);

    const images=[...frame.contentDocument.images];
    await Promise.all(images.map(img=>img.complete?Promise.resolve():new Promise(resolve=>{img.onload=resolve;img.onerror=resolve;})));
    if(frame.contentDocument.fonts?.ready) await frame.contentDocument.fonts.ready;
    await new Promise(resolve=>setTimeout(resolve,350));

    const ref=String(quotation.display_ref||quotation.id||'quotation').replace(/[^a-z0-9_-]/gi,'_');
    const filename=`GIS-Quotation-${ref}.pdf`;
    const sheet=frame.contentDocument.querySelector('.sheet');
    if(!sheet) throw new Error('Quotation template could not be loaded.');
    const pdfBlob=await html2pdf().set({
      margin:0,
      image:{type:'jpeg',quality:0.98},
      html2canvas:{scale:2,useCORS:true,allowTaint:false,logging:false,backgroundColor:'#ffffff',windowWidth:794,windowHeight:1123,scrollX:0,scrollY:0},
      pagebreak:{mode:['avoid-all','css','legacy']},
      jsPDF:{unit:'mm',format:'a4',orientation:'portrait',compress:true}
    }).from(sheet).outputPdf('blob');

    frame.remove();frame=null;
    const url=URL.createObjectURL(pdfBlob);
    const anchor=document.createElement('a');
    anchor.href=url;anchor.download=filename;
    document.body.appendChild(anchor);anchor.click();anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    showToast('Quotation PDF downloaded to your PC.');
  }catch(error){showToast(error.message||'Could not download the quotation PDF.');}
  finally{if(frame)frame.remove();if(button){button.disabled=false;button.textContent=originalText;}}
}

async function shareDocumentPdf(type, record, items){
  const button=$(type==='quotation'?'shareQuotationPdfButton':'shareInvoicePdfButton');
  const originalText=button?.textContent||'↗ Share PDF';
  if(button){button.disabled=true;button.textContent='Preparing PDF…';}
  let frame;
  try{
    const html2pdf=await loadHtml2Pdf();
    frame=document.createElement('iframe');
    frame.style.cssText='position:fixed;left:-10000px;top:0;width:900px;height:1250px;border:0;';
    document.body.appendChild(frame);
    const html=await buildDocumentHtml(type,record,items);
    const printableHtml=html.replace(/<div class="no-print"[\s\S]*?<\/div>\s*<\/main>/,'</main>').replace(/<script>[\s\S]*?<\/script>/g,'');
    frame.contentDocument.open();frame.contentDocument.write(printableHtml);frame.contentDocument.close();
    const images=[...frame.contentDocument.images];
    await Promise.all(images.map(img=>img.complete?Promise.resolve():new Promise(resolve=>{img.onload=resolve;img.onerror=resolve;})));
    await new Promise(resolve=>setTimeout(resolve,250));
    const ref=String(record.display_ref||record.id||type).replace(/[^a-z0-9_-]/gi,'_');
    const filename=`GIS-${type==='quotation'?'Quotation':'Invoice'}-${ref}.pdf`;
    const pdfBlob=await html2pdf().set({
      margin:0,filename,image:{type:'jpeg',quality:0.96},
      html2canvas:{scale:2,useCORS:true,logging:false,windowWidth:900,scrollY:0},
      pagebreak:{mode:['css','legacy']},
      jsPDF:{unit:'mm',format:'a4',orientation:'portrait'}
    }).from(frame.contentDocument.querySelector('.sheet')).outputPdf('blob');
    frame.remove();frame=null;
    const file=new File([pdfBlob],filename,{type:'application/pdf'});
    const canSharePdf=typeof navigator.share==='function' && typeof navigator.canShare==='function' && navigator.canShare({files:[file]});
    if(canSharePdf){
      try{
        await navigator.share({files:[file],title:`GIS Curtain Décor ${type==='quotation'?'Quotation':'Invoice'}`});
        showToast('PDF share menu opened. Choose an app to share the PDF.');
        return;
      }catch(shareError){
        if(shareError && shareError.name==='AbortError'){
          showToast('PDF sharing was cancelled.');
          return;
        }
        console.warn('Native PDF sharing unavailable; downloading PDF instead.',shareError);
      }
    }
    const url=URL.createObjectURL(pdfBlob);
    const anchor=document.createElement('a');anchor.href=url;anchor.download=filename;
    document.body.appendChild(anchor);anchor.click();anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    showToast('PDF downloaded. You can now share it from your device or Downloads folder.');
  }catch(error){showToast(error.message||`Could not prepare the ${type} PDF.`);}
  finally{if(frame)frame.remove();if(button){button.disabled=false;button.textContent=originalText;}}
}

const documentTemplateCache = {};
async function loadDocumentTemplate(type){
  if(!['invoice','quotation'].includes(type)) throw new Error('Unknown document template.');
  if(!documentTemplateCache[type]){
    const path=`templates/${type}-preview.html`;
    documentTemplateCache[type]=fetch(path,{cache:'no-cache'}).then(response=>{
      if(!response.ok) throw new Error(`Could not load ${type} preview template (${response.status}).`);
      return response.text();
    }).catch(error=>{delete documentTemplateCache[type];throw error;});
  }
  return documentTemplateCache[type];
}
function replaceTemplateTokens(template, values){
  return template.replace(/\{\{([A-Z_]+)\}\}/g,(match,key)=>values[key]??'');
}
async function buildDocumentHtml(type, record, items){
  const isQuotation=type==='quotation';
  let template=await loadDocumentTemplate(type);
  const dateRaw=isQuotation?(record.quotation_date||''):(record.invoice_date||'');
  const dateParts=String(dateRaw).includes('-')?String(dateRaw).split('-'):[];
  const displayDate=dateParts.length===3?`${dateParts[2]}/${dateParts[1]}/${dateParts[0]}`:dateRaw;
  const logoUrl=new URL('assets/gis-curtain-icon%20(1).png',window.location.href).href;
  const pdfNumber=value=>Number(value||0).toLocaleString('en-LK',{minimumFractionDigits:2,maximumFractionDigits:2});
  const rows=(items||[]).map((item,index)=>`<tr><td class="center">${String(index+1).padStart(2,'0')}.</td><td>${escapeHtml(item.description||'')}</td><td class="center">${escapeHtml(item.qty??'')}</td><td class="num">${pdfNumber(item.rate)}</td><td class="num">${pdfNumber(item.amount)}</td></tr>`).join('')||'<tr><td colspan="5" class="center">No items</td></tr>';
  const subtotal=Number(record.subtotal)||0;
  const installation=Number(record.installation_charges)||0;
  const transport=Number(record.transport_charges)||0;
  const grandTotal=subtotal+installation+transport;
  const discount=Number(record.discount)||0;
  const netTotal=record.net_total!==undefined?Number(record.net_total):Number(record.total??(grandTotal-discount));
  const advance=Number(record.advance)||0;
  const balance=record.balance!==undefined?Number(record.balance):Math.max(0,netTotal-advance);
  const totalRow=(label,value,strong=false,showZero=false)=>`<tr${strong?' class="strong"':''}><td colspan="4">${label}</td><td>${(showZero||Number(value)!==0)?pdfNumber(value):''}</td></tr>`;
  const totalRows=[totalRow('Total',subtotal,true,true),totalRow('Installation Charges',installation),totalRow('Transport Charges',transport),totalRow('Grand Total',grandTotal,true,true),totalRow('Discount',discount),totalRow('Net Total',netTotal,true,true),totalRow('Advance Paid',advance),totalRow('Balance to be Paid',balance,true,true)].join('');
  const terms=escapeHtml(record.terms||(isQuotation?'Validity: 07 Days\nPayment: 40% in Advance and the balance upon delivery & installation.':'Payment: 40% in Advance and the balance upon delivery & installation.'));
  const notes=record.notes?`<section class="notes"><b>Notes:</b> ${escapeHtml(record.notes).replace(/\n/g,'<br>')}</section>`:'';
  const values={
    LOGO_URL:logoUrl,
    CUSTOMER_NAME:escapeHtml(record.customer_name||''),
    PHONE:escapeHtml(record.phone||''),
    SECOND_PHONE:escapeHtml(record.second_phone||''),
    DATE:escapeHtml(displayDate),
    REFERENCE:escapeHtml(record.display_ref||record.id||''),
    EXTRA_REFERENCE:!isQuotation?`Quotation Ref: ${escapeHtml(record.quotation_ref||record.quotation_id||'—')}<br>Customer ID: ${escapeHtml(record.customer_id||'—')}`:'',
    ITEM_ROWS:rows,
    TOTAL_ROWS:totalRows,
    TERMS:terms,
    NOTES:notes
  };
  return replaceTemplateTokens(template,values);
}
function buildQuotationHtml(quotation,items){return buildDocumentHtml('quotation',quotation,items);}
function buildInvoiceHtml(invoice,items){return buildDocumentHtml('invoice',invoice,items);}
async function printQuotationDocument(quotation,items){
  // Open the print window synchronously from the user's click so the browser
  // does not block it as an unsolicited popup.
  const win=window.open('','_blank','width=1000,height=800');
  if(!win){showToast('Please allow pop-ups to print the quotation.');return;}
  try{
    win.document.open();
    win.document.write(await buildQuotationHtml(quotation,items));
    win.document.close();

    // Wait until the quotation template and logo are ready before opening
    // the native browser print dialogue.
    const doc=win.document;
    const images=[...doc.images];
    await Promise.all(images.map(img=>img.complete
      ? Promise.resolve()
      : new Promise(resolve=>{img.onload=resolve;img.onerror=resolve;})));
    if(doc.fonts?.ready) await doc.fonts.ready;
    await new Promise(resolve=>setTimeout(resolve,250));
    win.focus();
    win.print();
  }catch(error){
    try{win.close();}catch(closeError){}
    showToast(error.message||'Could not open the quotation print dialogue.');
  }
}
async function printInvoiceDocument(invoice,items){
  const win=window.open('','_blank','width=1000,height=800');
  if(!win){showToast('Please allow pop-ups to print the invoice.');return;}
  try{win.document.open();win.document.write(await buildInvoiceHtml(invoice,items));win.document.close();}
  catch(error){win.close();showToast(error.message||'Could not open invoice preview.');}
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

// Dashboard action buttons route to the active quotation and invoice workflows.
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



// Customer registration: customer IDs are generated by the Worker and saved to D1.
async function renderRecentCustomers(){
  const host=$("recentCustomersList");if(!host)return;
  host.innerHTML='<div class="empty-result">Loading customers...</div>';
  try{
    const data=await api('/customers');
    const rows=data.customers||[];
    host.innerHTML=rows.length?rows.map(c=>`<button class="result-row" type="button" data-customer-id="${escapeHtml(c.id)}"><span class="result-main"><strong class="result-title">${escapeHtml(c.name)}</strong><span class="result-meta">${escapeHtml(c.phone||'')} ${c.second_phone?`· ${escapeHtml(c.second_phone)}`:''}</span></span><span class="result-side"><span class="status approved">${escapeHtml(c.id)}</span><span>→</span></span></button>`).join(''):'<div class="empty-result">No customers registered yet.</div>';
    host.querySelectorAll('[data-customer-id]').forEach(button=>button.addEventListener('click',()=>{setPage('Search Customers');$('recordSearch').value=button.dataset.customerId;renderSearch();}));
  }catch(error){host.innerHTML=`<div class="empty-result">${escapeHtml(error.message)}</div>`;}
}
$("refreshCustomersButton").addEventListener('click',renderRecentCustomers);
$("customerForm").addEventListener('reset',()=>{
  setTimeout(()=>{$("newCustomerId").value='';$("customerSaveResult").classList.add('hidden');},0);
});
$("customerForm").addEventListener('submit',async event=>{
  event.preventDefault();
  const name=$("newCustomerName").value.trim(),phone=$("newCustomerPhone").value.trim(),secondPhone=$("newCustomerSecondPhone").value.trim();
  if(!name||!phone){showToast('Please enter customer name and contact number.');return;}
  const submit=event.submitter;if(submit){submit.disabled=true;submit.dataset.originalText=submit.textContent;submit.textContent='Saving...';}
  try{
    const saved=await api('/customers',{method:'POST',body:JSON.stringify({name,phone,secondPhone})});
    $("newCustomerId").value=saved.customerId;
    const result=$("customerSaveResult");result.innerHTML=`<strong>Customer saved successfully.</strong><br>Customer ID: ${escapeHtml(saved.customerId)}`;result.classList.remove('hidden');
    showToast(`Customer ${saved.customerId} saved.`);
    await renderRecentCustomers();await renderRecent();
  }catch(error){showToast(error.message||'Could not save customer.');}
  finally{if(submit){submit.disabled=false;submit.textContent=submit.dataset.originalText||'Save Customer';}}
});

// Standalone invoice form: same customer/items/totals workflow as a quotation.
function openInvoiceForm(){
  $("iCustomerName").value="";$("iPhone").value="";$("iSecondPhone").value="";
  $("iCustomerId").value="";$("iAddPhone").checked=false;$("iSecondPhoneWrap").classList.add("hidden");
  $("iInstallation").value="0";$("iTransport").value="0";$("iDiscount").value="0";$("iAdvance").value="0";$("iNotes").value="";$("iTerms").value="";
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
  const installation=Math.max(0,Number($("iInstallation").value)||0),transport=Math.max(0,Number($("iTransport").value)||0);
  const grandTotal=subtotal+installation+transport,discount=Math.max(0,Number($("iDiscount").value)||0);
  const netTotal=Math.max(0,grandTotal-discount),advance=Math.max(0,Number($("iAdvance").value)||0);
  $("iSubtotal").textContent=money(subtotal);$("iGrandTotal").textContent=money(grandTotal);
  $("iNetTotal").textContent=money(netTotal);$("iBalance").textContent=money(Math.max(0,netTotal-advance));
  [...$("invoiceItems").querySelectorAll("tr")].forEach((tr,i)=>tr.querySelector(".item-amount").textContent=money(rows[i]?.amount||0));
}
$("addInvoiceItem").addEventListener("click",addInvoiceItem);
$("iAddPhone").addEventListener("change",e=>$("iSecondPhoneWrap").classList.toggle("hidden",!e.target.checked));
["iInstallation","iTransport","iDiscount","iAdvance"].forEach(id=>$(id).addEventListener("input",calculateInvoice));
$("cancelInvoice").addEventListener("click",()=>setPage("Invoices"));
$("backToInvoices").addEventListener("click",()=>setPage("Invoices"));
$("invoiceForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const name=$("iCustomerName").value.trim(),phone=$("iPhone").value.trim();
  const rows=readInvoiceRows().filter(x=>x.description.trim()&&x.qty>0);
  if(!name||!phone){showToast("Please enter customer name and contact number.");return;}
  if(!rows.length){showToast("Please add at least one valid invoice item.");return;}
  const subtotal=rows.reduce((s,x)=>s+x.amount,0),installationCharges=Math.max(0,Number($("iInstallation").value)||0),transportCharges=Math.max(0,Number($("iTransport").value)||0);
  const grandTotal=subtotal+installationCharges+transportCharges,discount=Math.max(0,Number($("iDiscount").value)||0);
  const total=Math.max(0,grandTotal-discount),advance=Math.max(0,Number($("iAdvance").value)||0);
  const payload={customer:{name,phone,secondPhone:$("iSecondPhone").value.trim()},items:rows,subtotal,installationCharges,transportCharges,grandTotal,discount,total,advance,balance:Math.max(0,total-advance),notes:$("iNotes").value,terms:$("iTerms").value};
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
  $("qInstallation").value="0";$("qTransport").value="0";$("qDiscount").value="0";$("qAdvance").value="0";$("qNotes").value="";$("qTerms").value="";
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
  const rows=readQuotationRows(),subtotal=rows.reduce((s,x)=>s+x.amount,0);
  const installation=Math.max(0,Number($("qInstallation").value)||0),transport=Math.max(0,Number($("qTransport").value)||0);
  const grandTotal=subtotal+installation+transport,discount=Math.max(0,Number($("qDiscount").value)||0);
  const netTotal=Math.max(0,grandTotal-discount),advance=Math.max(0,Number($("qAdvance").value)||0);
  $("qSubtotal").textContent=money(subtotal);$("qGrandTotal").textContent=money(grandTotal);
  $("qNetTotal").textContent=money(netTotal);$("qBalance").textContent=money(Math.max(0,netTotal-advance));
  [...$("quotationItems").querySelectorAll("tr")].forEach((tr,i)=>{const r=rows[i];tr.querySelector(".item-amount").textContent=money(r?.amount||0);});
}
$("addQuotationItem").addEventListener("click",addQuotationItem);
$("qAddPhone").addEventListener("change",e=>$("qSecondPhoneWrap").classList.toggle("hidden",!e.target.checked));
["qInstallation","qTransport","qDiscount","qAdvance"].forEach(id=>$(id).addEventListener("input",calculateQuotation));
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
  const subtotal=rows.reduce((sum,x)=>sum+x.amount,0),installationCharges=Math.max(0,Number($("qInstallation").value)||0),transportCharges=Math.max(0,Number($("qTransport").value)||0);
  const grandTotal=subtotal+installationCharges+transportCharges,discount=Math.max(0,Number($("qDiscount").value)||0);
  const total=Math.max(0,grandTotal-discount),advance=Math.max(0,Number($("qAdvance").value)||0);
  const payload={customer:{name,phone,secondPhone:$("qSecondPhone").value.trim()},items:rows,subtotal,installationCharges,transportCharges,grandTotal,discount,total,advance,balance:Math.max(0,total-advance),notes:$("qNotes").value,terms:$("qTerms").value};
  const submit=event.submitter; if(submit){submit.disabled=true;submit.dataset.originalText=submit.textContent;submit.textContent="Saving...";}
  try{
    const saved=await api('/quotations',{method:'POST',body:JSON.stringify(payload)});
    $("qCustomerId").value=saved.customerId;
    showToast(`Draft quotation ${saved.quotationId} saved to Cloudflare D1.`);
    await renderRecent();setPage("New Quotation");
  }catch(err){showToast(`Save failed: ${err.message}`);}
  finally{if(submit){submit.disabled=false;submit.textContent=submit.dataset.originalText||"Save Draft";}}
});
