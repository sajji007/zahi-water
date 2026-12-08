/* Zahi Water — language switch (English / Roman Urdu / Urdu).
   The app is written in Roman Urdu + English. This file swaps visible text that exactly
   matches a known phrase, so every screen follows the chosen language without changing data. */
(function () {
  // [ Roman/English text in app , English , Urdu ]
  const P = [
    // navigation & sections
    ['Dashboard', 'Dashboard', 'ڈیش بورڈ'], ['Sales & Dispatch', 'Sales & Dispatch', 'سیل اور ڈسپیچ'], ['Daily Route Sheet', 'Daily Route Sheet', 'روزانہ روٹ شیٹ'],
    ['Dispatch & Counter POS', 'Dispatch & Counter POS', 'ڈسپیچ اور کاؤنٹر'], ['Customers', 'Customers', 'گاہک'], ['Empty Jars', 'Empty Jars', 'خالی بوتلیں'],
    ['Wholesale', 'Wholesale', 'ہول سیل'], ['Distribution', 'Distribution', 'ڈسٹری بیوشن'], ['Inventory', 'Inventory', 'اسٹاک'], ['Store', 'Store', 'اسٹور'],
    ['Store / Raw Material', 'Store / Raw Material', 'اسٹور / خام مال'], ['Suppliers & Purchases', 'Suppliers & Purchases', 'سپلائرز اور خریداری'],
    ['Accounts', 'Accounts', 'حسابات'], ['Payments / Ledger', 'Payments / Ledger', 'ادائیگی / لیجر'], ['Mahana Bill', 'Monthly Bill', 'ماہانہ بل'],
    ['Cash Sheet', 'Cash Sheet', 'کیش شیٹ'], ['Expenses', 'Expenses', 'اخراجات'], ['Reports', 'Reports', 'رپورٹس'], ['Settings', 'Settings', 'سیٹنگز'],
    ['Product Catalog', 'Product Catalog', 'پروڈکٹس'], ['Staff & Permissions', 'Staff & Permissions', 'عملہ اور اجازتیں'], ['Admin', 'Admin', 'ایڈمن'], ['Admin Control', 'Admin Control', 'ایڈمن کنٹرول'],
    // mobile tabs / headers
    ['Aaj', 'Today', 'آج'], ['Register', 'Register', 'رجسٹر'], ['Cash', 'Cash', 'نقد'], ['Mazeed', 'More', 'مزید'], ['Aaj ki List', "Today's List", 'آج کی فہرست'],
    ['Kis ke paas kitna', 'Who holds how much', 'کس کے پاس کتنا'], ['Roznamcha', 'Day Book', 'روزنامچہ'], ['Udhaar', 'Credit', 'ادھار'], ['Munafa', 'Profit', 'منافع'],
    ['Online', 'Online', 'آن لائن'], ['Package', 'Package', 'پیکج'], ['Sale', 'Sale', 'سیل'], ['SALE', 'SALE', 'سیل'], ['CASH', 'CASH', 'نقد'], ['ONLINE', 'ONLINE', 'آن لائن'], ['UDHAAR', 'CREDIT', 'ادھار'],
    ['Baqi', 'Due', 'باقی'], ['Ho gaye', 'Done', 'ہو گئے'], ['Sab', 'All', 'سب'], ['Kul', 'Total', 'کل'], ['Synced', 'Synced', 'محفوظ'], ['Offline', 'Offline', 'آف لائن'], ['Lock', 'Lock', 'لاک'],
    ['Tamam routes', 'All routes', 'تمام روٹس'], ['Tamam Routes', 'All Routes', 'تمام روٹس'], ['Rider?', 'Rider?', 'رائیڈر؟'], ['Rider chunein', 'Choose rider', 'رائیڈر چنیں'],
    ['Bottle', 'Bottle', 'بوتل'], ['Bottles', 'Bottles', 'بوتلیں'], ['Khali wapas', 'Empties back', 'خالی واپس'], ['Raqam', 'Amount', 'رقم'], ['Call', 'Call', 'کال'], ['WhatsApp', 'WhatsApp', 'واٹس ایپ'],
    ['Khata', 'Account', 'کھاتہ'], ['Aaj nahi', 'Not today', 'آج نہیں'], ['Dispatch', 'Dispatch', 'ڈسپیچ'], ['Din Band', 'Close Day', 'دن بند'], ['Din Band Karein', 'Close the Day', 'دن بند کریں'],
    ['Abhi nahi', 'Not now', 'ابھی نہیں'], ['Theek hai', 'OK', 'ٹھیک ہے'], ['Baad mein', 'Later', 'بعد میں'], ['Band karein', 'Close', 'بند کریں'], ['Chhorein', 'Skip', 'چھوڑیں'],
    ['Card', 'Card', 'کارڈ'], ['List', 'List', 'فہرست'], ['Tick wale Confirm', 'Confirm ticked', 'ٹک والے کنفرم'], ['Settle karein', 'Settle', 'سیٹل کریں'], ['Settle Karein', 'Settle', 'سیٹل کریں'],
    // register / ledger
    ['Btl', 'Btl', 'بوتل'], ['Bill', 'Bill', 'بل'], ['Jama', 'Paid', 'جمع'], ['Tareekh', 'Date', 'تاریخ'], ['Tafseel', 'Details', 'تفصیل'], ['Customer', 'Customer', 'گاہک'],
    ['Wusooli (payments)', 'Collections (payments)', 'وصولی (ادائیگیاں)'], ['Kul wusooli', 'Total collected', 'کل وصولی'], ['Kharche', 'Expenses', 'اخراجات'], ['Kul kharche', 'Total expenses', 'کل اخراجات'],
    ['Is din ka munafa', "This day's profit", 'اس دن کا منافع'], ['Aakhri', 'Last', 'آخری'], ['Mahane ka munafa', "Month's profit", 'مہینے کا منافع'], ['Maal ki laagat', 'Cost of goods', 'مال کی لاگت'],
    ['Pichle 7 din', 'Last 7 days', 'پچھلے 7 دن'], ['Is din koi delivery nahi', 'No delivery on this day', 'اس دن کوئی ڈیلیوری نہیں'], ['Is mahine abhi koi delivery nahi', 'No delivery this month yet', 'اس مہینے ابھی کوئی ڈیلیوری نہیں'],
    ['Statement', 'Statement', 'اسٹیٹمنٹ'], ['Sara record', 'All records', 'سارا ریکارڈ'], ['Pichla baqi', 'Previous balance', 'پچھلا باقی'], ['Tareekh / Tafseel', 'Date / Details', 'تاریخ / تفصیل'],
    ['Payment lo', 'Take payment', 'ادائیگی لیں'], ['Jama karein', 'Save payment', 'جمع کریں'], ['Edit', 'Edit', 'ترمیم'], ['Print', 'Print', 'پرنٹ'], ['Excel', 'Excel', 'ایکسل'], ['Order', 'Order', 'آرڈر'],
    ['Khali', 'Empties', 'خالی'], ['Guarantee', 'Guarantee', 'ضمانت'], ['Advance', 'Advance', 'ایڈوانس'], ['Saaf', 'Clear', 'صاف'], ['Is mahine', 'This month', 'اس مہینے'],
    ['Payment', 'Payment', 'ادائیگی'], ['Kis rider ne liye?', 'Which rider collected?', 'کس رائیڈر نے لیے؟'], ['Is waqt mein koi lain-dain nahi', 'No transactions in this period', 'اس مدت میں کوئی لین دین نہیں'],
    ['Khali bottles ka hisaab', 'Empty bottle account', 'خالی بوتلوں کا حساب'], ['Guarantee / Security', 'Guarantee / Security', 'ضمانت / سیکیورٹی'], ['Advance / Package', 'Advance / Package', 'ایڈوانس / پیکج'],
    ['Delivery Schedule', 'Delivery Schedule', 'ڈیلیوری شیڈول'], ['Schedule Save', 'Save schedule', 'شیڈول محفوظ'], ['Is customer ka apna Rate', "This customer's own rate", 'اس گاہک کا اپنا ریٹ'], ['Rate Save', 'Save rate', 'ریٹ محفوظ'],
    ['Roz', 'Daily', 'روز'], ['Har kuch din', 'Every few days', 'ہر کچھ دن'], ['Hafte ke din', 'Weekdays', 'ہفتے کے دن'], ['Save', 'Save', 'محفوظ'],
    // customers
    ['Naya', 'New', 'نیا'], ['Naya Customer', 'New Customer', 'نیا گاہک'], ['Yaad-dihani', 'Reminder', 'یاد دہانی'], ['Hisaab', 'Account', 'حساب'], ['Koi customer nahi mila', 'No customer found', 'کوئی گاہک نہیں ملا'],
    ['Yeh list Excel mein', 'This list to Excel', 'یہ فہرست ایکسل میں'], ['Band', 'Inactive', 'بند'], ['Bottle alert', 'Bottle alert', 'بوتل الرٹ'], ['15 din se nahi aaye', 'Not seen 15 days', '15 دن سے نہیں آئے'],
    // cash
    ['Haath mein', 'In hand', 'ہاتھ میں'], ['Jama hua', 'Submitted', 'جمع ہوا'], ['Verify', 'Verified', 'تصدیق'], ['Aaj ki sale ka hisaab', "Today's sales split", 'آج کی سیل کا حساب'],
    ['Har banday ka cash', "Each person's cash", 'ہر بندے کا نقد'], ['Counter / Office', 'Counter / Office', 'کاؤنٹر / دفتر'], ['Ghar', 'Homes', 'گھر'], ['Purani tafseeli Cash Sheet', 'Old detailed Cash Sheet', 'پرانی تفصیلی کیش شیٹ'],
    ['Aaj kisi rider ke paas cash nahi', 'No rider holds cash today', 'آج کسی رائیڈر کے پاس نقد نہیں'], ['Admin ke verify ka intezar…', 'Waiting for admin to verify…', 'ایڈمن کی تصدیق کا انتظار…'],
    // day close / features / sheet
    ['Aaj ka munafa', "Today's profit", 'آج کا منافع'], ['Cash abhi verify nahi hua', 'Cash not verified yet', 'نقد ابھی تصدیق نہیں ہوا'], ['Deliveries', 'Deliveries', 'ڈیلیوریاں'], ['Wusooli', 'Collections', 'وصولی'],
    ['Features On / Off', 'Features On / Off', 'فیچرز آن / آف'], ['Abhi Sync', 'Sync now', 'ابھی سنک'], ['Poora Sync', 'Full sync', 'پورا سنک'], ['Aaj is device ka istemaal', "This device's use today", 'آج اس ڈیوائس کا استعمال'],
    ['Meri Screens', 'My screens', 'میری اسکرینز'], ['Chunein', 'Choose', 'چنیں'], ['Ho gaya', 'Done', 'ہو گیا'], ['Is phone se Sign out / doosra account', 'Sign out of this phone / other account', 'اس فون سے سائن آؤٹ / دوسرا اکاؤنٹ'],
    ['Zabaan / Language', 'Language', 'زبان'],
    // PIN / login
    ['Apna account chunein', 'Choose your account', 'اپنا اکاؤنٹ چنیں'], ['Doosra', 'Other', 'دوسرا'], ['account', 'account', 'اکاؤنٹ'], ['PIN bhool gaye? Email se login', 'Forgot PIN? Log in with email', 'پن بھول گئے؟ ای میل سے لاگ اِن'],
    ['PIN se kholein', 'Open with PIN', 'پن سے کھولیں'], ['Apna 6 hindson ka PIN banayein', 'Create your 6-digit PIN', 'اپنا 6 ہندسوں کا پن بنائیں'], ['PIN dobara likhein', 'Enter PIN again', 'پن دوبارہ لکھیں'],
    // reports
    ['Smart Report', 'Smart Report', 'سمارٹ رپورٹ'], ['Tafseeli Statement', 'Detailed Statement', 'تفصیلی اسٹیٹمنٹ'], ['Kal', 'Yesterday', 'کل'], ['7 din', '7 days', '7 دن'], ['Is mahina', 'This month', 'یہ مہینہ'],
    ['Pichla mahina', 'Last month', 'پچھلا مہینہ'], ['Apni tareekh', 'Custom dates', 'اپنی تاریخ'], ['Paise aaye', 'Money in', 'پیسے آئے'], ['Naya udhaar', 'New credit', 'نیا ادھار'],
    ['Aap ke kaarobar ki baatein', 'Insights about your business', 'آپ کے کاروبار کی باتیں'], ['Top customers', 'Top customers', 'بہترین گاہک'], ['Sab se zyada udhaar', 'Highest credit', 'سب سے زیادہ ادھار'],
    ['Routes', 'Routes', 'روٹس'], ['Riders', 'Riders', 'رائیڈرز'], ['Khatre ki ghanti', 'Warnings', 'خطرے کی گھنٹی'], ['Koi delivery nahi', 'No deliveries', 'کوئی ڈیلیوری نہیں'], ['Kisi ka udhaar nahi', 'Nobody owes', 'کسی کا ادھار نہیں'],
    ['Rider ki koi delivery nahi', 'No rider deliveries', 'رائیڈر کی کوئی ڈیلیوری نہیں'], ['naya', 'new', 'نیا'], ['barabar', 'same', 'برابر'],
    // common old-screen words
    ['Cancel', 'Cancel', 'منسوخ'], ['Delete', 'Delete', 'حذف'], ['Date', 'Date', 'تاریخ'], ['Amount', 'Amount', 'رقم'], ['Status', 'Status', 'حالت'], ['Address', 'Address', 'پتہ'], ['Total', 'Total', 'کل'],
    ['Rider', 'Rider', 'رائیڈر'], ['Action', 'Action', 'عمل'], ['Actions', 'Actions', 'عمل'], ['Active', 'Active', 'فعال'], ['Inactive', 'Inactive', 'غیر فعال'], ['Delivered', 'Delivered', 'پہنچ گیا'],
    ['Pending', 'Pending', 'باقی'], ['Cancelled', 'Cancelled', 'منسوخ'], ['Balance', 'Balance', 'بیلنس'], ['Remarks', 'Remarks', 'نوٹ'], ['Notes', 'Notes', 'نوٹ'], ['Export', 'Export', 'ایکسپورٹ'],
    ['Export Excel', 'Export Excel', 'ایکسل ایکسپورٹ'], ['Print / PDF', 'Print / PDF', 'پرنٹ / پی ڈی ایف'], ['No record found', 'No record found', 'کوئی ریکارڈ نہیں ملا'], ['Route', 'Route', 'روٹ'],
    ['Staff', 'Staff', 'عملہ'], ['Product', 'Product', 'پروڈکٹ'], ['Price', 'Price', 'قیمت'], ['Rate', 'Rate', 'ریٹ'], ['Qty', 'Qty', 'تعداد'], ['Mobile Number', 'Mobile Number', 'موبائل نمبر'],
    ['Close Active Day', 'Close the Day', 'دن بند کریں'], ['Revert Previous Day', 'Reopen previous day', 'پچھلا دن واپس کھولیں'], ['Compact Tables', 'Compact tables', 'چھوٹی ٹیبلز'], ['Recovery', 'Collection', 'وصولی'],
    ['Cash in Hand', 'Cash in hand', 'ہاتھ میں نقد'], ['Counter Cash', 'Counter cash', 'کاؤنٹر نقد'], ['Rider Cash', 'Rider cash', 'رائیڈر نقد'], ['Credit', 'Credit', 'ادھار'], ['Outstanding', 'Outstanding', 'بقایا'],
    ['Company Settings', 'Company Settings', 'کمپنی سیٹنگز'], ['Sync Now', 'Sync now', 'ابھی سنک'], ['Login', 'Login', 'لاگ اِن'], ['Filter hatayein', 'Clear filter', 'فلٹر ہٹائیں'], ['Pichla Din Wapas', 'Reopen previous day', 'پچھلا دن واپس'], ['Chhoti Tables', 'Compact tables', 'چھوٹی ٹیبلز']
  ];
  const map = { en:new Map(), ur:new Map() };
  P.forEach(([src, en, ur]) => { if (en && en !== src) map.en.set(src, en); if (ur) { map.ur.set(src, ur); if (en) map.ur.set(en, ur); } });
  let lang = 'ru';
  let forcing = false;
  try { lang = window.zahiStorage?.getItem('zahi_lang') || localStorage.getItem('zahi_lang') || 'ru'; } catch (e) { lang = 'ru'; }
  const ORIG = '__zahiOrig';
  const swap = (raw) => {
    const m = map[lang]; if (!m) return null;
    const t = raw.trim(); if (!t) return null;
    const hit = m.get(t) || (t.endsWith(':') ? (m.get(t.slice(0, -1)) ? m.get(t.slice(0, -1)) + ':' : null) : null);
    return hit ? raw.replace(t, hit) : null;
  };
  const doText = (node) => {
    if (!node || node.nodeType !== 3) return;
    const parent = node.parentNode; if (!parent || /^(SCRIPT|STYLE|TEXTAREA|OPTION)$/.test(parent.nodeName)) return;
    if (parent.closest && parent.closest('[data-no-i18n]')) return;
    const current = node.nodeValue;
    if (!forcing && node[ORIG] !== undefined && current === node.__zahiLast) return;
    if (node[ORIG] === undefined || current !== node.__zahiLast) node[ORIG] = current;
    const out = lang === 'ru' ? node[ORIG] : (swap(node[ORIG]) ?? node[ORIG]);
    if (out !== current) node.nodeValue = out;
    node.__zahiLast = out;
  };
  const doEl = (el) => {
    if (!el || el.nodeType !== 1) return;
    if (el.hasAttribute && el.hasAttribute('placeholder')) {
      if (el.__zahiPh === undefined || (!forcing && el.getAttribute('placeholder') !== el.__zahiPhLast) || (forcing && el.getAttribute('placeholder') !== el.__zahiPhLast)) el.__zahiPh = el.__zahiPh !== undefined && el.getAttribute('placeholder') === el.__zahiPhLast ? el.__zahiPh : el.getAttribute('placeholder');
      const out = lang === 'ru' ? el.__zahiPh : (swap(el.__zahiPh) ?? el.__zahiPh);
      if (out !== el.getAttribute('placeholder')) el.setAttribute('placeholder', out);
      el.__zahiPhLast = out;
    }
  };
  const walk = (root) => {
    if (!root) return;
    if (root.nodeType === 3) return doText(root);
    if (root.nodeType !== 1) return;
    doEl(root);
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n; while ((n = tw.nextNode())) { if (n.nodeType === 3) doText(n); else doEl(n); }
  };
  let pending = new Set(), scheduled = false;
  const flush = () => { scheduled = false; const list = [...pending]; pending.clear(); list.forEach(walk); };
  const obs = new MutationObserver(muts => {
    if (lang === 'ru' && !document.documentElement.dataset.zahiLangWas) return;
    muts.forEach(m => {
      if (m.type === 'characterData') pending.add(m.target);
      else m.addedNodes.forEach(n => pending.add(n));
    });
    if (!scheduled) { scheduled = true; requestAnimationFrame(flush); }
  });
  const applyLangAttr = () => {
    document.documentElement.lang = lang === 'ur' ? 'ur' : 'en';
    document.documentElement.dataset.zahiLang = lang;
  };
  const start = () => {
    applyLangAttr();
    obs.observe(document.body, { childList:true, subtree:true, characterData:true });
    if (lang !== 'ru') walk(document.body);
  };
  window.zahiI18n = {
    get: () => lang,
    set: (next) => {
      document.documentElement.dataset.zahiLangWas = '1';
      lang = ['en', 'ur', 'ru'].includes(next) ? next : 'ru';
      try { window.zahiStorage?.setItem('zahi_lang', lang); } catch (e) { /* ignore */ }
      applyLangAttr();
      forcing = true; try { walk(document.body); } finally { forcing = false; }
    },
    t: (text) => (lang === 'ru' ? text : (map[lang]?.get(text) || text))
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
