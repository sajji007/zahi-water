    const { useState, useEffect, useMemo, useRef } = React;

    // Keep the app usable even if an older local backup contains damaged JSON.
    const safeReadJSON = (key, fallback) => {
      try {
        const value = zahiStorage.getItem(key);
        return value ? JSON.parse(value) : fallback;
      } catch (error) {
        console.warn(`Resetting invalid local data for ${key}.`, error);
        return fallback;
      }
    };

    const cleanRecordArray = (value, fallback = []) => {
      if (!Array.isArray(value)) return fallback;
      return value.filter(item => item !== null && typeof item === 'object' && !Array.isArray(item));
    };

    const safeReadArray = (key, fallback = []) => {
      const value = safeReadJSON(key, fallback);
      if (Array.isArray(value)) {
        const cleaned = cleanRecordArray(value, fallback);
        if (cleaned.length !== value.length) console.warn(`Removed ${value.length - cleaned.length} damaged record(s) from ${key}.`);
        return cleaned;
      }
      console.warn(`Resetting non-list local data for ${key}.`);
      return fallback;
    };

    const crc32 = bytes => {
      let crc = 0xffffffff;
      for (let index = 0; index < bytes.length; index += 1) {
        crc ^= bytes[index];
        for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
      }
      return (crc ^ 0xffffffff) >>> 0;
    };

    const createStoredZipBlob = (entryName, text) => {
      const encoder = new TextEncoder();
      const nameBytes = encoder.encode(entryName);
      const dataBytes = encoder.encode(text);
      const checksum = crc32(dataBytes);
      const localSize = 30 + nameBytes.length + dataBytes.length;
      const centralSize = 46 + nameBytes.length;
      const output = new Uint8Array(localSize + centralSize + 22);
      const view = new DataView(output.buffer);
      let offset = 0;
      const u16 = value => { view.setUint16(offset, value, true); offset += 2; };
      const u32 = value => { view.setUint32(offset, value >>> 0, true); offset += 4; };
      u32(0x04034b50); u16(20); u16(0x0800); u16(0); u16(0); u16(0); u32(checksum); u32(dataBytes.length); u32(dataBytes.length); u16(nameBytes.length); u16(0);
      output.set(nameBytes, offset); offset += nameBytes.length; output.set(dataBytes, offset); offset += dataBytes.length;
      const centralOffset = offset;
      u32(0x02014b50); u16(20); u16(20); u16(0x0800); u16(0); u16(0); u16(0); u32(checksum); u32(dataBytes.length); u32(dataBytes.length); u16(nameBytes.length); u16(0); u16(0); u16(0); u16(0); u32(0); u32(0);
      output.set(nameBytes, offset); offset += nameBytes.length;
      u32(0x06054b50); u16(0); u16(0); u16(1); u16(1); u32(centralSize); u32(centralOffset); u16(0);
      return new Blob([output], { type:'application/zip' });
    };

    const extractStoredJsonFromZip = buffer => {
      const bytes = new Uint8Array(buffer);
      const view = new DataView(buffer);
      if (view.getUint32(0, true) !== 0x04034b50) throw new Error('Invalid backup ZIP signature.');
      const method = view.getUint16(8, true);
      if (method !== 0) throw new Error('Unsupported compressed backup. Please use an M&U backup ZIP or JSON file.');
      const dataSize = view.getUint32(18, true);
      const nameLength = view.getUint16(26, true);
      const extraLength = view.getUint16(28, true);
      const dataOffset = 30 + nameLength + extraLength;
      if (dataOffset + dataSize > bytes.length) throw new Error('Backup ZIP is incomplete.');
      return new TextDecoder('utf-8').decode(bytes.slice(dataOffset, dataOffset + dataSize));
    };

    const getLocalISODate = (date = new Date()) => {
      const source = date instanceof Date ? date : new Date(date);
      const pkDate = new Date(source.getTime() + (5 * 60 * 60 * 1000));
      const year = pkDate.getUTCFullYear();
      const month = String(pkDate.getUTCMonth() + 1).padStart(2, '0');
      const day = String(pkDate.getUTCDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    };
    const normalizeBusinessDate = (value, fallbackStamp = '') => {
      const raw = String(value || '').trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
      if (raw.includes('T')) return getLocalISODate(new Date(raw));
      return fallbackStamp ? getLocalISODate(new Date(fallbackStamp)) : getLocalISODate();
    };

    const shiftDateValue = (value, days) => {
      const safeValue = /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? value : getLocalISODate();
      const base = new Date(`${safeValue}T12:00:00`);
      base.setDate(base.getDate() + days);
      return getLocalISODate(base);
    };

    const DateNavigator = ({ value, onChange, label = 'Select Date' }) => (
      <div className="min-w-[280px]">
        <label className="block text-[9px] font-black uppercase text-slate-500 mb-1">{label}</label>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => onChange(shiftDateValue(value, -1))} className="w-9 h-9 rounded-lg border border-sky-200 bg-white text-sky-700 hover:bg-sky-50" title="Previous Day"><i className="fa-solid fa-chevron-left"></i></button>
          <input type="date" value={value || getLocalISODate()} onChange={e => onChange(e.target.value || getLocalISODate())} className="min-w-0 flex-1 px-3 py-2 border border-sky-200 rounded-lg bg-white text-xs font-bold outline-none focus:border-sky-500" />
          <button type="button" onClick={() => onChange(shiftDateValue(value, 1))} className="w-9 h-9 rounded-lg border border-sky-200 bg-white text-sky-700 hover:bg-sky-50" title="Next Day"><i className="fa-solid fa-chevron-right"></i></button>
          <button type="button" onClick={() => onChange(getLocalISODate())} className="h-9 px-2 rounded-lg bg-sky-600 text-white text-[9px] font-black" title="Today">TODAY</button>
        </div>
      </div>
    );

    class AppErrorBoundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { error: null };
      }
      static getDerivedStateFromError(error) {
        return { error };
      }
      componentDidCatch(error, info) {
        console.error('Neer UI recovered from an unexpected screen error.', error, info);
      }
      render() {
        if (!this.state.error) return this.props.children;
        return (
          <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
            <div className="max-w-lg w-full bg-white border border-red-200 rounded-2xl p-6 shadow-lg text-center">
              <i className="fa-solid fa-triangle-exclamation text-red-500 text-3xl"></i>
              <h2 className="text-xl font-black text-slate-800 mt-3">Screen safely stopped</h2>
              <p className="text-sm text-slate-500 mt-2">A damaged old record was detected. Your saved data has not been deleted. Reload the app and try the screen again.</p>
              <button onClick={() => window.location.reload()} className="mt-5 bg-sky-600 text-white px-5 py-2.5 rounded-lg text-sm font-bold">Reload App</button>
              <p className="text-[10px] text-slate-400 mt-3 font-mono break-all">{String(this.state.error?.message || 'Unknown screen error')}</p>
            </div>
          </div>
        );
      }
    }

    const playWaterSound = () => {
      try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(450, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(950, ctx.currentTime + 0.1);
        gain.gain.setValueAtTime(0.1, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.1);
        osc.start();
        osc.stop(ctx.currentTime + 0.12);
      } catch (e) {
        console.warn("Audio blocked by browser.", e);
      }
    };

    const DEFAULT_PRODUCTS = [
      { id:'prod-19l', name:'19 Liter Jar (Galan)', category:'Jar Water', status:'Active', active:true, unitType:'Gallon', saleUnit:'Pack', retail:100, packPrice:100, singlePrice:100, wholesalePrice:100, dealerPrice:100, cost:50, singleCost:50, packCost:50, packUnits:1, minimumStock:0, reorderLevel:0 },
      { id:'prod-5l', name:'5 Liter Bottle', category:'Bottle Water', status:'Active', active:true, unitType:'Bottle', saleUnit:'Single', retail:70, packPrice:70, singlePrice:70, wholesalePrice:70, dealerPrice:70, cost:30, singleCost:30, packUnits:1, minimumStock:0, reorderLevel:0 },
      { id:'prod-1-5l', name:'1.5 Liter Bottle Pack', category:'Bottle Water', status:'Active', active:true, unitType:'Pack', saleUnit:'Pack', retail:330, packPrice:330, singlePrice:55, wholesalePrice:330, dealerPrice:330, cost:36.67, singleCost:36.67, packCost:220, packUnits:6, minimumStock:0, reorderLevel:0 },
      { id:'prod-500ml', name:'500ml Bottle Pack', category:'Bottle Water', status:'Active', active:true, unitType:'Pack', saleUnit:'Pack', retail:360, packPrice:360, singlePrice:30, wholesalePrice:360, dealerPrice:360, cost:21, singleCost:21, packCost:252, packUnits:12, minimumStock:0, reorderLevel:0 }
    ];

    // ===== Zahi Cloud (Firebase): one bundled SDK, one app, email login =====
    const ZAHI_FIREBASE_CONFIG = {
      apiKey: 'AIzaSyDvKb2CSpzV6AYWdPCy7rhwyx0eytjbz6Y',
      authDomain: 'neer-water-management.firebaseapp.com',
      projectId: 'neer-water-management',
      storageBucket: 'neer-water-management.firebasestorage.app',
      messagingSenderId: '847303832008',
      appId: '1:847303832008:web:4ccfc6df418ac5d152d0fd'
    };
    const ZAHI_PLANT_ID = 'neer';
    const zahiCloud = (() => {
      let mainApp = null; let mainAuth = null;
      const bundle = () => { if (!window.__zahiFirebaseBundle) throw new Error('Firebase SDK load nahi hua.'); return window.__zahiFirebaseBundle; };
      const app = () => {
        if (mainApp) return mainApp;
        const { initializeApp, getApps, getApp } = bundle().appModule;
        mainApp = getApps().find(item => item.name === 'zahi-main') ? getApp('zahi-main') : initializeApp(ZAHI_FIREBASE_CONFIG, 'zahi-main');
        return mainApp;
      };
      const auth = () => { if (!mainAuth) mainAuth = bundle().authModule.getAuth(app()); return mainAuth; };
      const authErrorText = (error) => {
        const code = String(error?.code || '');
        if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found') || code.includes('invalid-login')) return 'Email ya password ghalat hai.';
        if (code.includes('email-already-in-use')) return 'Yeh email pehle se registered hai — Login karein.';
        if (code.includes('weak-password')) return 'Password kam az kam 6 huroof ka ho.';
        if (code.includes('invalid-email')) return 'Email theek likhein (misal: name@gmail.com).';
        if (code.includes('network-request-failed')) return 'Internet nahi hai. Pehli dafa login ke liye internet zaroori hai.';
        if (code.includes('too-many-requests')) return 'Bohat zyada koshishein — thori der baad try karein.';
        return error?.message || String(error);
      };
      const createUserAsAdmin = async (email, password) => {
        const { initializeApp, getApps, getApp } = bundle().appModule;
        const A = bundle().authModule;
        const second = getApps().find(item => item.name === 'zahi-admin-create') ? getApp('zahi-admin-create') : initializeApp(ZAHI_FIREBASE_CONFIG, 'zahi-admin-create');
        const secondAuth = A.getAuth(second);
        try { await A.createUserWithEmailAndPassword(secondAuth, email, password); return { created:true }; }
        catch (error) { if (String(error?.code || '').includes('email-already-in-use')) return { created:false, exists:true }; throw error; }
        finally { try { await A.signOut(secondAuth); } catch (error) { /* ignore */ } }
      };
      return { bundle, app, auth, authErrorText, createUserAsAdmin, available: () => Boolean(window.__zahiFirebaseBundle) };
    })();
    if (zahiStorage.getItem('neer_fb_online') === null) zahiStorage.setItem('neer_fb_online', 'true');

    const DEFAULT_CUSTOMERS = [];

    // Zahi: optional modules that can be switched off from Settings > Modules.
    const ZAHI_DEFAULT_MODULES = { distribution:false, store:false, suppliers:false, inventory:true, expenses:true, 'staff-cash-handovers':true };
    const ZAHI_MODULE_OPTIONS = [
      ['wholesale','Wholesale','fa-store'], ['inventory','Inventory','fa-boxes-stacked'], ['expenses','Expenses','fa-money-bill-wave'],
      ['staff-cash-handovers','Cash Sheet','fa-cash-register'], ['distribution','Distribution','fa-truck-fast'],
      ['store','Store / Raw Material','fa-warehouse'], ['suppliers','Suppliers & Purchases','fa-truck-field']
    ];

    const DEFAULT_STAFF = [
      { id: 'S-1', user: 'admin', pass: 'admin', role: 'Admin', enabled: true, permissions: ['*'] },
      { id: 'S-2', user: 'staff', pass: 'staff', role: 'Staff', enabled: true, permissions: ['dashboard','dispatch-pos','customers','daily-route','wholesale-orders','payments-ledger','print'] }
    ];

    const normalizeStaffWithAdminFallback = (records = []) => {
      const cleaned = cleanRecordArray(records, []);
      if (cleaned.some(member => member && member.master === true && member.deleted !== true)) return cleaned;
      const activeAdmin = cleaned.find(member =>
        member &&
        member.deleted !== true &&
        String(member.user || '').trim().toLowerCase() === 'admin' &&
        String(member.role || '').trim().toLowerCase() === 'admin'
      );
      if (activeAdmin) {
        return cleaned.map(member => (
          String(member.user || '').trim().toLowerCase() === 'admin'
            ? { ...member, user: member.user || 'admin', role: 'Admin', enabled: true, permissions: ['*'], pass: member.pass || 'admin' }
            : member
        ));
      }
      return [{ ...DEFAULT_STAFF[0] }, ...cleaned.filter(member => String(member.user || '').trim().toLowerCase() !== 'admin')];
    };

    const EMPTY_PRODUCT_MASTER = {
      id:'', name:'', category:'Bottle Water', status:'Active', barcode:'', sku:'', image:'', unitType:'Pack',
      packPrice:'', singlePrice:'', wholesalePrice:'', dealerPrice:'', singleCost:'', packUnits:12,
      minimumStock:0, reorderLevel:0, tax:0, notes:''
    };

    const DEFAULT_RIDERS = [];

    const DEFAULT_INVENTORY_OPENING = {};

    const STAFF_PERMISSION_OPTIONS = [
      ['dashboard','Dashboard'],
      ['dashboard-revenue','Dashboard Revenue / Sales Widgets'],
      ['dashboard-profit','Dashboard Profit Widget'],
      ['dashboard-cash','Dashboard Cash & Bank Widgets'],
      ['daily-route','Daily Route Sheet'],
      ['dispatch-pos','Dispatch & Counter POS'],
      ['customers','Customers'],
      ['wholesale-register','Wholesale Register'],
      ['wholesale-orders','Wholesale Orders'],
      ['distribution-master','Distribution Master'],
      ['distribution-orders','Distribution Orders'],
      ['distribution-recovery','Distribution Recovery'],
      ['distribution-ledger','Distribution Ledger'],
      ['distribution-reports','Distribution Reports'],
      ['distribution-prices','Distribution Prices'],
      ['distribution-edit','Distribution Edit'],
      ['distribution-delete','Distribution Delete'],
      ['distribution-print','Distribution Print'],
      ['inventory','Finished Product Inventory'],
      ['store-inventory','Store / Raw Material Inventory'],
      ['suppliers-purchases','Suppliers & Purchases'],
      ['payments-ledger','Payments / Ledger'],
      ['cash-sheet','Cash Sheet'],
      ['expenses','Expenses'],
      ['reports','Reports'],
      ['product-catalog','Product Catalog'],
      ['settings','General Settings'],
      ['company-settings','Company Settings'],
      ['backup','Backup & Restore'],
      ['device-management','Device Management'],
      ['recycle-bin','Recycle Bin'],
      ['notifications','Notification Center'],
      ['theme','Theme Preference'],
      ['firebase-sync','Firebase / Cloud Sync'],
      ['staff-management','Staff Management'],
      ['delete-records','Delete Records'],
      ['edit-records','Edit Records'],
      ['print','Print'],
      ['export','Export']
    ];

    const DEFAULT_STORE_ITEMS = [];

    const DEFAULT_COMPANY_SETTINGS = {
      softwareName: 'Zahi Water Management',
      tagline: 'Smart Water Plant Management Software',
      poweredBy: 'Powered by Zahi Apps',
      supportEmail: '',
      softwareBrand: 'Zahi Apps',
      companyName: 'Neer Drinking Water',
      address: '',
      phone: '',
      email: '',
      logo: '',
      receiptFooter: 'Thank you for choosing Neer Drinking Water.'
    };

    const DEFAULT_PRINT_SETTINGS = {
      printerName: '',
      defaultPrinter: '',
      paperSize: '80mm',
      copies: 1,
      template: 'Professional Thermal',
      receiptTemplate: 'Professional Thermal',
      fontSize: 12,
      lineSpacing: 1.25,
      headerText: 'Neer Drinking Water',
      footerText: 'Thank you for choosing Neer Drinking Water.',
      headerLine1: 'Neer Drinking Water',
      headerLine2: '',
      footerLine1: 'Powered by Zahi Water Management',
      footerLine2: 'T&C: Kindly verify all items and quantities before checkout.',
      footerLine3: 'Thank you for choosing NEER.',
      headerLine1FontSize: 14,
      headerLine2FontSize: 10,
      footerLine1FontSize: 8,
      footerLine2FontSize: 9,
      footerLine3FontSize: 9,
      showHeaderLine1: true,
      showHeaderLine2: true,
      showFooterLine1: true,
      showFooterLine2: true,
      showFooterLine3: true,
      showLogo: true,
      showQr: false,
      showQR: false,
      paymentQr: '',
      qrImage: '',
      selectedLogo: '',
      showPreviousBalance: true,
      previousBalance: true,
      autoPrint: false
    };

    const DEFAULT_CATEGORY_SETTINGS = {
      productCategories: ['Jar Water', 'Bottle Water', 'Accessories'],
      customerCategories: ['Regular Customer', 'Office', 'Shop', 'Home'],
      storeCategories: ['Bottle / Packaging', 'Cap / Seal', 'Label / Sticker', 'Chemical / Cleaning', 'Repair / Spare Parts', 'Other'],
      expenseCategories: ['Fuel / Diesel', 'Rider Expense', 'Staff Expense', 'Repair / Maintenance', 'Utilities', 'Rent', 'Miscellaneous'],
      routeNames: ['General Route']
    };

    const createSequenceId = (prefix, records = []) => {
      const max = (Array.isArray(records) ? records : []).reduce((highest, row) => {
        const match = String(row?.id || row?.invoice || row?.invoiceNo || '').match(new RegExp(`^${prefix}-?(\\d+)$`, 'i'));
        return match ? Math.max(highest, Number(match[1]) || 0) : highest;
      }, 0);
      return `${prefix}-${String(max + 1).padStart(5, '0')}`;
    };

    const calcLedgerBalance = (previousBalance, debitAmount = 0, creditAmount = 0) => (
      (Number(previousBalance) || 0) + (Number(debitAmount) || 0) - (Number(creditAmount) || 0)
    );
    const formatLedgerBalance = (value) => {
      const n = Number(value) || 0;
      if (n === 0) return 'Rs. 0';
      const label = n > 0 ? `-Rs. ${Math.abs(n).toLocaleString()}` : `+Rs. ${Math.abs(n).toLocaleString()}`;
      return label;
    };
    const formatReceiptTime = (value = new Date()) => {
      const date = value instanceof Date ? value : new Date(value);
      const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
      return safeDate.toLocaleTimeString([], { hour:'2-digit', minute:'2-digit', second:'2-digit' });
    };
    const getSortStamp = (date, timeOrIso) => {
      if (timeOrIso && String(timeOrIso).includes('T')) return String(timeOrIso);
      return `${date || ''} ${timeOrIso || ''}`;
    };
    const handleEnterMoveNext = (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
      const tag = String(e.target?.tagName || '').toLowerCase();
      if (tag === 'textarea' || e.target?.type === 'submit' || e.target?.dataset?.allowEnter === 'true') return;
      e.preventDefault();
      const form = e.currentTarget;
      const fields = Array.from(form.querySelectorAll('input, select, textarea, button'))
        .filter(el => !el.disabled && el.type !== 'hidden' && el.type !== 'submit' && el.offsetParent !== null);
      const index = fields.indexOf(e.target);
      const next = fields[index + 1];
      if (next) next.focus();
    };
    const isOnlineLikeMethod = (method) => {
      const text = String(method || '').toLowerCase();
      return text.includes('online') || text.includes('bank') || text.includes('jazz');
    };
    const isCashLikeMethod = (method) => {
      return !isOnlineLikeMethod(method);
    };
    const getSchemeFreeQty = (line) => {
      const explicit = Number(line?.freeQty ?? line?.bonusQty ?? line?.schemeFreeQty ?? line?.freeQuantity);
      if (Number.isFinite(explicit) && explicit > 0) return explicit;
      const scheme = String(line?.scheme || line?.schemeText || line?.deal || '').match(/(\d+)\s*\+\s*(\d+)/);
      if (!scheme) return 0;
      const buy = Number(scheme[1]) || 0;
      const free = Number(scheme[2]) || 0;
      const paidQty = Number(line?.paidQty ?? line?.chargedQty ?? line?.billableQty ?? line?.qty) || 0;
      return buy > 0 ? Math.floor(paidQty / buy) * free : 0;
    };
    const getLinePaidQty = (line) => {
      const explicitPaid = Number(line?.paidQty ?? line?.chargedQty ?? line?.billableQty);
      if (Number.isFinite(explicitPaid) && explicitPaid >= 0) return explicitPaid;
      const qty = Math.max(0, Number(line?.qty ?? line?.quantity) || 0);
      const freeQty = getSchemeFreeQty(line);
      return line?.quantityIncludesFree === true || line?.qtyIncludesFree === true ? Math.max(0, qty - freeQty) : qty;
    };
    const getLineDeliveredQty = (line) => {
      const qty = Math.max(0, Number(line?.qty ?? line?.quantity) || 0);
      const paidQty = getLinePaidQty(line);
      const freeQty = getSchemeFreeQty(line);
      return line?.quantityIncludesFree === true || line?.qtyIncludesFree === true ? Math.max(qty, paidQty + freeQty) : paidQty + freeQty;
    };
    const getLineRevenue = (line, fallbackRate = 0) => {
      const rate = Number(line?.rate ?? line?.retail ?? line?.price ?? fallbackRate) || 0;
      return getLinePaidQty(line) * rate;
    };
    const calculateLineTotal = (line, fallbackRate = 0) => getLineRevenue(line, fallbackRate);
    const calculateDiscount = (grossSales, manualDiscount = 0, storedNet = null) => {
      const manual = Math.max(0, Number(manualDiscount) || 0);
      const explicitNet = Number(storedNet);
      if (Number.isFinite(explicitNet)) return Math.max(manual, Math.max(0, Number(grossSales || 0) - Math.max(0, explicitNet)));
      return manual;
    };
    const calculateSchemeDiscount = (lines = []) => (Array.isArray(lines) ? lines : []).reduce((sum, line) => {
      const rate = Number(line?.rate ?? line?.retail ?? line?.price) || 0;
      return sum + (getSchemeFreeQty(line) * rate);
    }, 0);
    const calculateNetSales = (grossSales, discount = 0) => Math.max(0, (Number(grossSales) || 0) - (Number(discount) || 0));
    const calculateLedgerBalance = (previousBalance, currentBill, paidAmount) => (Number(previousBalance) || 0) + (Number(currentBill) || 0) - (Number(paidAmount) || 0);
    const calculateProfit = ({ revenue = 0, cost = 0, manualDiscount = 0, expenses = 0 } = {}) =>
      (Number(revenue) || 0) - (Number(cost) || 0) - (Number(manualDiscount) || 0) - (Number(expenses) || 0);

    const createBusinessCalculationEngine = ({
      products = [], orders = [], archivedOrders = [], wholesaleOrders = [], distributorOrders = [], distributorPayments = [], payments = [], expenses = [], fixedExpenses = [],
      customers = [], distributors = [], riders = [], staff = [], handovers = [], getUnitCost, getWholesaleOrderItems, getDistributorOrderItems
    }) => {
      const amount = value => Number.isFinite(Number(value)) ? Number(value) : 0;
      const productMap = new Map(products.map(product => [String(product.id), product]));
      const inRange = (date, startDate, endDate) => String(date || '') >= startDate && String(date || '') <= endDate;
      const isDelivered = record => ['delivered', 'partial'].includes(String(record?.status || '').toLowerCase());
      const methodKind = (method, paymentStatus = '') => {
        const text = `${method || ''} ${paymentStatus || ''}`.toLowerCase();
        if (isOnlineLikeMethod(text) || text.includes('easypaisa')) return 'online';
        if (text.includes('credit') || text.includes('udhaar') || text.includes('pending') || text.includes('account')) return 'credit';
        return 'cash';
      };
      const uniqueRecords = list => {
        const map = new Map();
        (Array.isArray(list) ? list : []).filter(record => record && record.deleted !== true).forEach((record, index) => {
          const id = String(record.id || record.invoice || record.invoiceNo || `record-${index}`);
          const previous = map.get(id);
          const stamp = new Date(record.updatedAt || record.createdAt || `${record.date || ''}T00:00:00`).getTime() || 0;
          const previousStamp = previous ? (new Date(previous.updatedAt || previous.createdAt || `${previous.date || ''}T00:00:00`).getTime() || 0) : -1;
          if (!previous || stamp >= previousStamp) map.set(id, record);
        });
        return Array.from(map.values());
      };
      const regularMetrics = order => {
        const lines = Array.isArray(order?.fullCart) && order.fullCart.length
          ? order.fullCart
          : [{ ...order, id:order?.product, productId:order?.product, rate:order?.rate ?? order?.retail ?? productMap.get(String(order?.product))?.retail }];
        const grossSales = lines.reduce((sum, line) => {
          const product = productMap.get(String(line.productId || line.id || order?.product));
          return sum + calculateLineTotal(line, line.rate ?? product?.retail);
        }, 0);
        const explicitDiscount = Math.max(0, amount(order?.discount ?? order?.discountAmount));
        const manualDiscount = calculateDiscount(grossSales, explicitDiscount, order?.totalBill);
        const schemeDiscount = calculateSchemeDiscount(lines);
        const discount = manualDiscount + schemeDiscount;
        const netSales = calculateNetSales(grossSales, manualDiscount);
        const totalCost = lines.reduce((sum, line) => {
          const product = productMap.get(String(line.productId || line.id || order?.product));
          return sum + amount(getUnitCost(product, line.unit || order?.unit || 'Pack')) * getLineDeliveredQty(line);
        }, 0);
        const inferredPaid = String(order?.paymentStatus || '').toLowerCase() === 'received' ? netSales : 0;
        const paidAmount = Math.max(0, Math.min(netSales, amount(order?.paidAmount ?? order?.cashCollected ?? order?.receivedCash ?? order?.paid ?? inferredPaid)));
        const channel = methodKind(order?.paymentMethod || order?.collectionMode, order?.paymentStatus);
        return {
          grossSales, discount, manualDiscount, schemeDiscount, netSales, totalCost, paidAmount, channel,
          freeQty:lines.reduce((sum, line) => sum + getSchemeFreeQty(line), 0),
          deliveredQty:lines.reduce((sum, line) => sum + getLineDeliveredQty(line), 0),
          netProfit:calculateProfit({ revenue:grossSales, cost:totalCost, manualDiscount, schemeDiscount }),
          cashPaid:channel === 'cash' ? paidAmount : 0,
          onlinePaid:channel === 'online' ? paidAmount : 0,
          creditAmount:Math.max(0, netSales - paidAmount)
        };
      };
      const wholesaleMetrics = order => {
        const lines = getWholesaleOrderItems(order);
        const computedGross = lines.reduce((sum, line) => sum + calculateLineTotal(line, line.rate), 0);
        const grossSales = Number.isFinite(Number(order?.gross)) ? Math.max(0, Number(order.gross)) : computedGross;
        const explicitDiscount = Math.max(0, amount(order?.discount));
        const manualDiscount = calculateDiscount(grossSales, explicitDiscount, order?.total);
        const schemeDiscount = calculateSchemeDiscount(lines);
        const discount = manualDiscount + schemeDiscount;
        const netSales = calculateNetSales(grossSales, manualDiscount);
        const totalCost = lines.reduce((sum, line) => {
          const product = productMap.get(String(line.productId || line.id));
          return sum + amount(getUnitCost(product, line.unit || 'Pack')) * getLineDeliveredQty(line);
        }, 0);
        const paidAmount = Math.max(0, Math.min(netSales, amount(order?.paidAmount ?? order?.paid)));
        const channel = methodKind(order?.paymentMethod || order?.collectionMode, order?.paymentStatus);
        return {
          grossSales, discount, manualDiscount, schemeDiscount, netSales, totalCost, paidAmount, channel,
          freeQty:lines.reduce((sum, line) => sum + getSchemeFreeQty(line), 0),
          deliveredQty:lines.reduce((sum, line) => sum + getLineDeliveredQty(line), 0),
          netProfit:calculateProfit({ revenue:grossSales, cost:totalCost, manualDiscount, schemeDiscount }),
          cashPaid:channel === 'cash' ? paidAmount : 0,
          onlinePaid:channel === 'online' ? paidAmount : 0,
          creditAmount:Math.max(0, amount(order?.remaining ?? (netSales - paidAmount)))
        };
      };
      const distributorMetrics = order => {
        const lines = (typeof getDistributorOrderItems === 'function' ? getDistributorOrderItems(order) : getWholesaleOrderItems(order));
        const computedGross = lines.reduce((sum, line) => sum + calculateLineTotal(line, line.rate), 0);
        const grossSales = Number.isFinite(Number(order?.gross)) ? Math.max(0, Number(order.gross)) : computedGross;
        const explicitDiscount = Math.max(0, amount(order?.discount));
        const manualDiscount = calculateDiscount(grossSales, explicitDiscount, order?.total);
        const schemeDiscount = calculateSchemeDiscount(lines);
        const discount = manualDiscount + schemeDiscount;
        const netSales = calculateNetSales(grossSales, manualDiscount);
        const totalCost = lines.reduce((sum, line) => {
          const product = productMap.get(String(line.productId || line.id));
          return sum + amount(getUnitCost(product, line.unit || 'Pack')) * getLineDeliveredQty(line);
        }, 0);
        const paidAmount = Math.max(0, Math.min(netSales, amount(order?.paidAmount ?? order?.paid)));
        const channel = methodKind(order?.paymentMethod || order?.collectionMode, order?.paymentStatus);
        return {
          grossSales, discount, manualDiscount, schemeDiscount, netSales, totalCost, paidAmount, channel,
          freeQty:lines.reduce((sum, line) => sum + getSchemeFreeQty(line), 0),
          deliveredQty:lines.reduce((sum, line) => sum + getLineDeliveredQty(line), 0),
          netProfit:calculateProfit({ revenue:grossSales, cost:totalCost, manualDiscount, schemeDiscount }),
          cashPaid:channel === 'cash' ? paidAmount : 0,
          onlinePaid:channel === 'online' ? paidAmount : 0,
          creditAmount:Math.max(0, amount(order?.remaining ?? (netSales - paidAmount)))
        };
      };
      const summarizeRange = (startDate, endDate = startDate) => {
        const summary = {
          grossSales:0, discount:0, netSales:0, totalCost:0, netProfit:0,
          cashSales:0, onlineSales:0, recovery:0, cashRecovery:0, onlineRecovery:0,
          cashInHand:0, cashAndBank:0, creditSales:0, outstandingCredit:0,
          expenses:0, cashExpenses:0, onlineExpenses:0, riderExpenses:0, counterCash:0, riderCashExpected:0, riderCashReceived:0, wholesaleSales:0, wholesaleCash:0, wholesaleOnline:0, wholesaleCredit:0,
          distributorSales:0, distributorCash:0, distributorOnline:0, distributorCredit:0, distributorRecovery:0, distributorOutstanding:0,
          deliveredOrders:0, dispatchedOrders:0, pendingOrders:0
        };
        uniqueRecords([...(orders || []), ...(archivedOrders || [])]).forEach(order => {
          if (inRange(order.date, startDate, endDate) && String(order.status || '').toLowerCase() === 'pending') summary.pendingOrders += 1;
          if (!isDelivered(order) || !inRange(order.date, startDate, endDate)) return;
          const metrics = regularMetrics(order);
          summary.grossSales += metrics.grossSales;
          summary.discount += metrics.discount;
          summary.netSales += metrics.netSales;
          summary.totalCost += metrics.totalCost;
          summary.netProfit += metrics.netProfit;
          if (order.riderId) summary.riderCashExpected += metrics.cashPaid;
          else { summary.cashSales += metrics.cashPaid; summary.counterCash += metrics.cashPaid; }
          summary.onlineSales += metrics.onlinePaid;
          summary.creditSales += metrics.creditAmount;
          if (isDelivered(order)) summary.deliveredOrders += 1;
          if (!order.isCounterSale) summary.dispatchedOrders += 1;
        });
        uniqueRecords(wholesaleOrders).forEach(order => {
          if (inRange(order.date, startDate, endDate) && String(order.status || '').toLowerCase() === 'pending') summary.pendingOrders += 1;
          if (String(order.status || '').toLowerCase() === 'cancelled' || !inRange(order.date, startDate, endDate)) return;
          const metrics = wholesaleMetrics(order);
          summary.grossSales += metrics.grossSales;
          summary.discount += metrics.discount;
          summary.netSales += metrics.netSales;
          summary.totalCost += metrics.totalCost;
          summary.netProfit += metrics.netProfit;
          summary.wholesaleSales += metrics.netSales;
          summary.wholesaleCredit += metrics.creditAmount;
          summary.creditSales += metrics.creditAmount;
          if (isDelivered(order)) summary.deliveredOrders += 1;
        });
        uniqueRecords(wholesaleOrders).filter(order => order.deleted !== true && String(order.status || '').toLowerCase() !== 'cancelled').forEach(order => {
          const history = Array.isArray(order.paymentHistory) && order.paymentHistory.length
            ? order.paymentHistory
            : (amount(order.paidAmount ?? order.paid) > 0 ? [{ date:order.date, amount:order.paidAmount ?? order.paid, method:order.paymentMethod || order.collectionMode, initialPayment:true }] : []);
          history.filter(payment => inRange(payment.date || order.date, startDate, endDate)).forEach(payment => {
            const paid = Math.max(0, amount(payment.amount));
            const isInitialPayment = payment.initialPayment === true || String(payment.note || '').toLowerCase().includes('initial invoice payment');
            if (isInitialPayment) {
              if (methodKind(payment.method, '') === 'online') { summary.onlineSales += paid; summary.wholesaleOnline += paid; }
              else { summary.cashSales += paid; summary.counterCash += paid; summary.wholesaleCash += paid; }
            } else {
              summary.recovery += paid;
              if (methodKind(payment.method, '') === 'online') summary.onlineRecovery += paid;
              else summary.cashRecovery += paid;
            }
          });
        });
        uniqueRecords(distributorOrders).forEach(order => {
          if (inRange(order.date, startDate, endDate) && String(order.status || '').toLowerCase() === 'pending') summary.pendingOrders += 1;
          if (String(order.status || '').toLowerCase() === 'cancelled' || !inRange(order.date, startDate, endDate)) return;
          const metrics = distributorMetrics(order);
          summary.grossSales += metrics.grossSales;
          summary.discount += metrics.discount;
          summary.netSales += metrics.netSales;
          summary.totalCost += metrics.totalCost;
          summary.netProfit += metrics.netProfit;
          summary.distributorSales += metrics.netSales;
          summary.distributorCredit += metrics.creditAmount;
          summary.creditSales += metrics.creditAmount;
          if (isDelivered(order)) summary.deliveredOrders += 1;
        });
        uniqueRecords(distributorOrders).filter(order => order.deleted !== true && String(order.status || '').toLowerCase() !== 'cancelled').forEach(order => {
          const history = Array.isArray(order.paymentHistory) && order.paymentHistory.length
            ? order.paymentHistory
            : (amount(order.paidAmount ?? order.paid) > 0 ? [{ date:order.date, amount:order.paidAmount ?? order.paid, method:order.paymentMethod || order.collectionMode, initialPayment:true }] : []);
          history.filter(payment => inRange(payment.date || order.date, startDate, endDate)).forEach(payment => {
            const paid = Math.max(0, amount(payment.amount));
            const isInitialPayment = payment.initialPayment === true || String(payment.note || '').toLowerCase().includes('initial invoice payment');
            if (isInitialPayment) {
              if (methodKind(payment.method, '') === 'online') { summary.onlineSales += paid; summary.distributorOnline += paid; }
              else { summary.cashSales += paid; summary.counterCash += paid; summary.distributorCash += paid; }
            } else {
              summary.recovery += paid;
              summary.distributorRecovery += paid;
              if (methodKind(payment.method, '') === 'online') summary.onlineRecovery += paid;
              else summary.cashRecovery += paid;
            }
          });
        });
        uniqueRecords(distributorPayments).filter(payment => inRange(payment.date, startDate, endDate)).forEach(payment => {
          const paid = Math.max(0, amount(payment.amount));
          summary.recovery += paid;
          summary.distributorRecovery += paid;
          if (methodKind(payment.paymentMethod || payment.collectionMode, '') === 'online') summary.onlineRecovery += paid;
          else summary.cashRecovery += paid;
        });
        uniqueRecords(payments).filter(payment => inRange(payment.date, startDate, endDate)).forEach(payment => {
          const paid = Math.max(0, amount(payment.amount));
          summary.recovery += paid;
          if (methodKind(payment.paymentMethod || payment.collectionMode, '') === 'online') summary.onlineRecovery += paid;
          else if (payment.riderId) summary.riderCashExpected += paid;
          else summary.cashRecovery += paid;
        });
        uniqueRecords(expenses).filter(expense => inRange(expense.date, startDate, endDate)).forEach(expense => {
          const value = Math.max(0, amount(expense.amount));
          summary.expenses += value;
          if (methodKind(expense.paymentMethod || expense.collectionMode || expense.paymentMode, '') === 'online') summary.onlineExpenses += value;
          else summary.cashExpenses += value;
          if (expense.expenseOwnerType === 'Rider' || expense.riderId) summary.riderExpenses += value;
        });
        uniqueRecords(fixedExpenses).filter(expense => inRange(expense.date, startDate, endDate)).forEach(expense => {
          const value = Math.max(0, amount(expense.amount));
          summary.expenses += value;
          if (methodKind(expense.paymentMethod || expense.collectionMode || expense.paymentMode, '') === 'online') summary.onlineExpenses += value;
          else summary.cashExpenses += value;
        });
        summary.outstandingCredit = uniqueRecords(customers).reduce((sum, customer) => sum + Math.max(0, amount(customer.creditBalance)), 0)
          + uniqueRecords(wholesaleOrders).filter(order => String(order.status || '').toLowerCase() !== 'cancelled').reduce((sum, order) => sum + Math.max(0, amount(order.remaining)), 0)
          + uniqueRecords(distributorOrders).filter(order => String(order.status || '').toLowerCase() !== 'cancelled').reduce((sum, order) => sum + Math.max(0, amount(order.remaining)), 0);
        summary.distributorOutstanding = uniqueRecords(distributorOrders).filter(order => String(order.status || '').toLowerCase() !== 'cancelled').reduce((sum, order) => sum + Math.max(0, amount(order.remaining)), 0);
        uniqueRecords(handovers).filter(row => inRange(row.date, startDate, endDate) && row.kind === 'rider').forEach(row => {
          summary.riderCashReceived += Math.max(0, amount(row.receivedCash ?? row.amount));
        });
        const nonRiderCashExpenses = summary.cashExpenses - summary.riderExpenses;
        summary.cashInHand = summary.counterCash + summary.cashRecovery + summary.riderCashReceived - Math.max(0, nonRiderCashExpenses);
        summary.cashAndBank = summary.cashInHand + summary.onlineSales + summary.onlineRecovery - summary.onlineExpenses;
        summary.netProfit = summary.netProfit - summary.expenses;
        return summary;
      };
      const riderDayStats = date => uniqueRecords(riders).map(rider => {
        const riderOrders = uniqueRecords([...(orders || []), ...(archivedOrders || [])]).filter(order => order.date === date && order.riderId === rider.id && !order.isCounterSale);
        const delivered = riderOrders.filter(isDelivered);
        const metrics = delivered.map(regularMetrics);
        const cashOrders = metrics.reduce((sum, row) => sum + row.cashPaid, 0);
        const onlineOrders = metrics.reduce((sum, row) => sum + row.onlinePaid, 0);
        const creditAmount = metrics.reduce((sum, row) => sum + row.creditAmount, 0);
        const riderPayments = uniqueRecords(payments).filter(payment => payment.date === date && payment.riderId === rider.id);
        const recoveryCash = riderPayments.filter(payment => methodKind(payment.paymentMethod || payment.collectionMode, '') === 'cash').reduce((sum, payment) => sum + Math.max(0, amount(payment.amount)), 0);
        const recoveryOnline = riderPayments.filter(payment => methodKind(payment.paymentMethod || payment.collectionMode, '') === 'online').reduce((sum, payment) => sum + Math.max(0, amount(payment.amount)), 0);
        const riderExpense = uniqueRecords(expenses).filter(expense => expense.date === date && expense.expenseOwnerType === 'Rider' && expense.riderId === rider.id && methodKind(expense.paymentMethod || expense.collectionMode || expense.paymentMode, '') !== 'online').reduce((sum, expense) => sum + Math.max(0, amount(expense.amount)), 0);
        const cashInHand = cashOrders + recoveryCash - riderExpense;
        const handover = uniqueRecords(handovers).find(item => item.date === date && item.riderId === rider.id && item.kind === 'rider');
        const physicalCash = handover ? amount(handover.receivedCash ?? handover.amount) : null;
        return {
          rider, assigned:riderOrders.length, delivered:delivered.length,
          pending:riderOrders.filter(order => String(order.status).toLowerCase() === 'pending').length,
          cancelled:riderOrders.filter(order => String(order.status).toLowerCase() === 'cancelled').length,
          cashOrders:metrics.filter(row => row.cashPaid > 0).length,
          udhaarOrders:metrics.filter(row => row.creditAmount > 0).length,
          onlineOrders:metrics.filter(row => row.onlinePaid > 0).length,
          orderCash:cashOrders, recoveryCash, onlineAmount:onlineOrders + recoveryOnline, creditAmount,
          grossCash:cashOrders + recoveryCash, expenses:riderExpense, expectedCash:cashInHand, cashInHand,
          handover, receivedCash:physicalCash, difference:physicalCash === null ? null : physicalCash - cashInHand
        };
      });
      const normalizeUserKey = value => String(value || '').trim().toLowerCase();
      const paymentCollectorUser = payment => (
        payment?.staff ||
        payment?.user ||
        payment?.createdBy ||
        payment?.receivedBy ||
        payment?.cashier ||
        payment?.servedBy ||
        ''
      );
      const staffOwnsPayment = (payment, member) => {
        if (!payment || payment.riderId) return false;
        const collector = normalizeUserKey(paymentCollectorUser(payment));
        const memberUser = normalizeUserKey(member?.user);
        if (collector && memberUser) return collector === memberUser;
        return String(member?.role || '').toLowerCase() === 'admin';
      };
      const staffOwnsWholesalePayment = (payment, member) => {
        const collector = normalizeUserKey(paymentCollectorUser(payment));
        const memberUser = normalizeUserKey(member?.user);
        if (collector && memberUser) return collector === memberUser;
        return String(member?.role || '').toLowerCase() === 'admin';
      };
      const staffDayStats = date => {
        const map = {};
        uniqueRecords(staff).forEach(member => {
          const memberOrders = uniqueRecords([...(orders || []), ...(archivedOrders || [])]).filter(order => order.date === date && isDelivered(order) && order.staff === member.user && !order.riderId);
          const metrics = memberOrders.map(regularMetrics);
          let cashSales = metrics.reduce((sum, row) => sum + row.cashPaid, 0);
          let online = metrics.reduce((sum, row) => sum + row.onlinePaid, 0);
          const credit = metrics.reduce((sum, row) => sum + row.creditAmount, 0);
          let recovery = 0;
          uniqueRecords(payments).filter(payment => payment.date === date && staffOwnsPayment(payment, member)).forEach(payment => {
            const paid = Math.max(0, amount(payment.amount));
            if (methodKind(payment.paymentMethod || payment.collectionMode, '') === 'online') online += paid;
            else { cashSales += paid; recovery += paid; }
          });
          uniqueRecords(wholesaleOrders).forEach(order => (Array.isArray(order.paymentHistory) ? order.paymentHistory : []).filter(payment => (payment.date || order.date) === date && staffOwnsWholesalePayment(payment, member)).forEach(payment => {
            const paid = Math.max(0, amount(payment.amount));
            const isInitialPayment = payment.initialPayment === true || String(payment.note || '').toLowerCase().includes('initial invoice payment');
            if (methodKind(payment.method, '') === 'online') online += paid;
            else { cashSales += paid; if (!isInitialPayment) recovery += paid; }
          }));
          uniqueRecords(distributorOrders).forEach(order => (Array.isArray(order.paymentHistory) ? order.paymentHistory : []).filter(payment => (payment.date || order.date) === date && staffOwnsWholesalePayment(payment, member)).forEach(payment => {
            const paid = Math.max(0, amount(payment.amount));
            const isInitialPayment = payment.initialPayment === true || String(payment.note || '').toLowerCase().includes('initial distributor invoice payment');
            if (methodKind(payment.method, '') === 'online') online += paid;
            else { cashSales += paid; if (!isInitialPayment) recovery += paid; }
          }));
          uniqueRecords(distributorPayments).filter(payment => payment.date === date && staffOwnsPayment(payment, member)).forEach(payment => {
            const paid = Math.max(0, amount(payment.amount));
            if (methodKind(payment.paymentMethod || payment.collectionMode, '') === 'online') online += paid;
            else { cashSales += paid; recovery += paid; }
          });
          const staffExpense = uniqueRecords(expenses).filter(expense => expense.date === date && expense.expenseOwnerType === 'Staff' && expense.staffUser === member.user).reduce((sum, expense) => sum + Math.max(0, amount(expense.amount)), 0);
          const handover = uniqueRecords(handovers).find(item => item.date === date && item.staff === member.user && item.kind !== 'rider');
          map[member.user] = { grossCash:cashSales, expenses:staffExpense, total:cashSales - staffExpense, recovery, online, credit, spotSales:Math.max(0, cashSales - recovery), isHandedOver:Boolean(handover), verifiedAmount:handover ? amount(handover.amount) : 0 };
        });
        const adminMember = uniqueRecords(staff).find(member => String(member?.role || '').toLowerCase() === 'admin') || uniqueRecords(staff)[0];
        if (adminMember && map[adminMember.user]) {
          const regularCounterPayments = uniqueRecords(payments).filter(payment => payment.date === date && !payment.riderId);
          const expectedCashRecovery = regularCounterPayments
            .filter(payment => methodKind(payment.paymentMethod || payment.collectionMode, '') !== 'online')
            .reduce((sum, payment) => sum + Math.max(0, amount(payment.amount)), 0);
          const expectedOnlineRecovery = regularCounterPayments
            .filter(payment => methodKind(payment.paymentMethod || payment.collectionMode, '') === 'online')
            .reduce((sum, payment) => sum + Math.max(0, amount(payment.amount)), 0);
          let expectedWholesaleCashRecovery = 0;
          let expectedWholesaleOnlineRecovery = 0;
          uniqueRecords(wholesaleOrders).forEach(order => (Array.isArray(order.paymentHistory) ? order.paymentHistory : [])
            .filter(payment => (payment.date || order.date) === date)
            .forEach(payment => {
              const paid = Math.max(0, amount(payment.amount));
              const isInitialPayment = payment.initialPayment === true || String(payment.note || '').toLowerCase().includes('initial invoice payment');
              if (isInitialPayment) return;
              if (methodKind(payment.method, '') === 'online') expectedWholesaleOnlineRecovery += paid;
              else expectedWholesaleCashRecovery += paid;
            }));
          let expectedDistributorCashRecovery = 0;
          let expectedDistributorOnlineRecovery = 0;
          uniqueRecords(distributorOrders).forEach(order => (Array.isArray(order.paymentHistory) ? order.paymentHistory : [])
            .filter(payment => (payment.date || order.date) === date)
            .forEach(payment => {
              const paid = Math.max(0, amount(payment.amount));
              const isInitialPayment = payment.initialPayment === true || String(payment.note || '').toLowerCase().includes('initial distributor invoice payment');
              if (isInitialPayment) return;
              if (methodKind(payment.method, '') === 'online') expectedDistributorOnlineRecovery += paid;
              else expectedDistributorCashRecovery += paid;
            }));
          uniqueRecords(distributorPayments).filter(payment => payment.date === date).forEach(payment => {
            const paid = Math.max(0, amount(payment.amount));
            if (methodKind(payment.paymentMethod || payment.collectionMode, '') === 'online') expectedDistributorOnlineRecovery += paid;
            else expectedDistributorCashRecovery += paid;
          });
          const assignedCashRecovery = Object.values(map).reduce((sum, row) => sum + Math.max(0, amount(row.recovery)), 0);
          const assignedOnline = Object.values(map).reduce((sum, row) => sum + Math.max(0, amount(row.online)), 0);
          const missingCashRecovery = Math.max(0, expectedCashRecovery + expectedWholesaleCashRecovery + expectedDistributorCashRecovery - assignedCashRecovery);
          const missingOnlineRecovery = Math.max(0, expectedOnlineRecovery + expectedWholesaleOnlineRecovery + expectedDistributorOnlineRecovery - assignedOnline);
          if (missingCashRecovery > 0 || missingOnlineRecovery > 0) {
            const current = map[adminMember.user];
            const nextGrossCash = Math.max(0, amount(current.grossCash)) + missingCashRecovery;
            const nextRecovery = Math.max(0, amount(current.recovery)) + missingCashRecovery;
            const nextOnline = Math.max(0, amount(current.online)) + missingOnlineRecovery;
            map[adminMember.user] = {
              ...current,
              grossCash: nextGrossCash,
              recovery: nextRecovery,
              online: nextOnline,
              spotSales: Math.max(0, nextGrossCash - nextRecovery),
              total: nextGrossCash - Math.max(0, amount(current.expenses))
            };
          }
        }
        return map;
      };
      return Object.freeze({
        calculateLineTotal,
        calculateOrderTotals:regularMetrics,
        calculateNetSales,
        calculateDiscount,
        calculateSchemeDiscount,
        calculateTotalCost:(lines = []) => (Array.isArray(lines) ? lines : []).reduce((sum, line) => {
          const product = productMap.get(String(line.productId || line.id));
          return sum + amount(getUnitCost(product, line.unit || 'Pack')) * getLineDeliveredQty(line);
        }, 0),
        calculateNetProfit:(record, type = 'regular') => (type === 'distribution' ? distributorMetrics(record) : (type === 'wholesale' ? wholesaleMetrics(record) : regularMetrics(record))).netProfit,
        calculateProfit,
        calculateCashSummary:summarizeRange,
        calculateLedgerBalance,
        calculateDashboardStats:summarizeRange,
        calculateRiderCash:riderDayStats,
        calculateCashSheet:summarizeRange,
        calculateInventoryStock:(opening = {}, movements = []) => {
          const stock = {};
          Object.entries(opening || {}).forEach(([key, value]) => { stock[key] = { opening:amount(value), in:0, out:0, balance:amount(value) }; });
          uniqueRecords(movements).forEach(move => {
            const key = move.unit === 'Single' ? `${move.productId}:Single` : move.productId;
            if (!stock[key]) stock[key] = { opening:0, in:0, out:0, balance:0 };
            const qty = Math.max(0, amount(move.qty));
            if (move.type === 'Stock In') stock[key].in += qty;
            else stock[key].out += qty;
            stock[key].balance = stock[key].opening + stock[key].in - stock[key].out;
          });
          return stock;
        },
        summarizeRange, riderDayStats, staffDayStats, regularMetrics, wholesaleMetrics, distributorMetrics, methodKind
      });
    };

    const APP_VERSION = window.MU_APP_VERSION || 'Current';
    const V013_FRESH_START_MARKER = 'neer_v013_fresh_start_complete';
    const V013_FRESH_START_AT_KEY = 'neer_v013_fresh_start_at';
    const V015_OFFLINE_FRESH_MARKER = 'neer_v015_offline_fresh_complete';
    const V015_OFFLINE_FRESH_AT_KEY = 'neer_v015_offline_fresh_at';
    const V015_DATA_EPOCH_KEY = 'neer_data_epoch_id';
    const V444_FACTORY_RESET_MARKER = 'neer_v444_factory_reset_complete';
    const V444_FACTORY_RESET_AT_KEY = 'neer_v444_factory_reset_at';
    const V013_BUSINESS_CLOUD_MODULES = [
      'customers','orders','customerOrders','archivedOrders','payments','recovery','inventoryOpening','inventoryMovements',
      'products','wholesaleShops','wholesaleCustomers','wholesaleOrders','expenses','fixedExpenses','handovers','cashSheet',
      'riderReports','riders','distributors','distributorOrders','distributorPayments','distributorPrices','storeItems','storeMovements','suppliers','purchases','supplierPayments','activityLogs',
      'recycleBin','notifications','emptyJars','emptyJarMovements','receipts','staff'
    ];
    const LEGACY_TRANSACTION_DATE_CUTOFF = '2026-06-28';
    const LEGACY_FRESH_START_CUTOFF = '2026-06-27T19:00:00.000Z';
    const DEFAULT_STAFF_PERMISSIONS = ['dashboard','dispatch-pos','customers','daily-route','wholesale-orders','payments-ledger','print'];
    const DEFAULT_DISTRIBUTOR_FORM = {
      companyName:'', ownerName:'', mobile:'', alternateMobile:'', cnic:'', city:'', area:'', address:'', route:'',
      creditLimit:0, openingBalance:0, securityDeposit:0, status:'Active', notes:''
    };
    const LEGACY_TRANSACTION_MODULES = [
      ['neer_orders','customerOrders'],
      ['neer_archived_orders','archivedOrders'],
      ['neer_payments','payments'],
      ['neer_inventory_movements','inventoryMovements'],
      ['neer_wholesale_orders','wholesaleOrders'],
      ['neer_expenses','expenses'],
      ['neer_fixed_expenses','fixedExpenses'],
      ['neer_handovers','handovers'],
      ['neer_store_movements','storeMovements'],
      ['neer_purchases','purchases'],
      ['neer_supplier_payments','supplierPayments'],
      ['neer_empty_jar_movements','emptyJarMovements'],
      ['neer_activity_logs','activityLogs']
    ];
    const LEGACY_TRANSACTION_CLOUD_MODULES = LEGACY_TRANSACTION_MODULES.map(row => row[1]);
    const getRecordBusinessDate = (record) => {
      const directDate = String(record?.date || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(directDate)) return directDate;
      const stamp = record?.createdAt || record?.updatedAt || record?.deletedAt || '';
      const parsed = stamp ? new Date(stamp) : null;
      return parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : '';
    };
    const isLegacyTransactionRecord = (moduleName, record) => (
      LEGACY_TRANSACTION_CLOUD_MODULES.includes(moduleName) &&
      Boolean(getRecordBusinessDate(record)) &&
      getRecordBusinessDate(record) < LEGACY_TRANSACTION_DATE_CUTOFF
    );
    const buildLegacyStableId = (moduleName, record, index = 0) => {
      if (record?.id) return String(record.id);
      if (record?.invoice) return String(record.invoice);
      if (record?.key) return String(record.key);
      const hint = record?.phone || record?.mobile || record?.customerId || record?.shopId || record?.name || record?.businessName || index;
      return `${moduleName}-${String(hint).replace(/[^a-z0-9_-]+/gi, '-').slice(0, 36)}-${index}`;
    };
    const LEGACY_PRE_RESET_BACKUP_KEY = ['neer', 'v', '40', 'pre', 'reset', 'backup'].join('_');
    const LEGACY_PRE_RESET_BACKUP_AT_KEY = `${LEGACY_PRE_RESET_BACKUP_KEY}_at`;
    const LEGACY_REVIEW_BACKUP_KEY = ['neer', `v${String(1).padStart(2, '0')}`, '1', 'pre', 'review', 'backup'].join('_');
    const LEGACY_REVIEW_BACKUP_AT_KEY = `${LEGACY_REVIEW_BACKUP_KEY}_at`;
    const LEGACY_FRESH_START_AT_KEY = ['neer', 'v', '40', 'fresh', 'start', 'at'].join('_');
    const buildLegacySafetyBackup = (stamp) => {
      const storage = {};
      for (let index = 0; index < zahiStorage.length; index += 1) {
        const key = zahiStorage.key(index);
        if (key && key.startsWith('neer_') && !key.startsWith(LEGACY_PRE_RESET_BACKUP_KEY) && !key.startsWith(LEGACY_REVIEW_BACKUP_KEY)) storage[key] = zahiStorage.getItem(key);
      }
      const read = (key, fallback) => {
        try { return storage[key] ? JSON.parse(storage[key]) : fallback; }
        catch (error) { return fallback; }
      };
      return {
        app: read('neer_company_settings', DEFAULT_COMPANY_SETTINGS)?.softwareName || 'Zahi Water Management',
        appVersion: APP_VERSION,
        backupType: 'pre-version-upgrade-full-json',
        backupDate: stamp,
        customers: read('neer_customers', []), orders: read('neer_orders', []), payments: read('neer_payments', []),
        expenses: read('neer_expenses', []), fixedExpenses: read('neer_fixed_expenses', []), products: read('neer_products', DEFAULT_PRODUCTS),
        staff: read('neer_staff', DEFAULT_STAFF), riders: read('neer_riders', []), archivedOrders: read('neer_archived_orders', []),
        handovers: read('neer_handovers', []), inventoryOpening: read('neer_inventory_opening', {}), inventoryMovements: read('neer_inventory_movements', []),
        wholesaleCustomers: read('neer_wholesale_customers', []), wholesaleOrders: read('neer_wholesale_orders', []),
        storeItems: read('neer_store_items', []), storeMovements: read('neer_store_movements', []), suppliers: read('neer_suppliers', []),
        purchases: read('neer_purchases', []), supplierPayments: read('neer_supplier_payments', []), activityLogs: read('neer_activity_logs', []),
        companySettings: read('neer_company_settings', DEFAULT_COMPANY_SETTINGS), printSettings: read('neer_print_settings', DEFAULT_PRINT_SETTINGS),
        categorySettings: read('neer_category_settings', DEFAULT_CATEGORY_SETTINGS), devices: read('neer_devices', []),
        recycleBin: read('neer_recycle_bin', []), notifications: read('neer_notifications', []),
        invoiceCounter: Number(storage.neer_invoice_counter) || 1, depositSlipCounter: Number(storage.neer_deposit_slip_counter) || 1,
        checkinDate: storage.neer_checkin_date || getLocalISODate(), rawLocalStorage: storage
      };
    };
    const prepareLegacyTransactionCleanup = () => {
      if (zahiStorage.getItem('neer_fresh_start_version')) return;
      const stamp = new Date().toISOString();
      const backup = buildLegacySafetyBackup(stamp);
      try {
        zahiStorage.setItem(LEGACY_REVIEW_BACKUP_KEY, JSON.stringify(backup));
        zahiStorage.setItem(LEGACY_REVIEW_BACKUP_AT_KEY, stamp);
        if (!zahiStorage.getItem(LEGACY_REVIEW_BACKUP_KEY)) throw new Error('Backup verification failed.');
      } catch (error) {
        console.error('[Zahi migration] Cleanup paused because the safety backup could not be stored.', error);
        zahiStorage.setItem('neer_legacy_migration_error', String(error?.message || error));
        return;
      }

      const deviceId = zahiStorage.getItem('neer_fb_device_id') || `DEV-${Date.now()}`;
      const oldQueue = safeReadArray('neer_fb_pending_record_queue', []).filter(item => !isLegacyTransactionRecord(item?.moduleName, item?.record));
      const tombstones = [];
      const permanentTombstones = safeReadJSON('neer_permanent_tombstones', {}) || {};
      LEGACY_TRANSACTION_MODULES.forEach(([storageKey, moduleName]) => {
        const records = safeReadArray(storageKey, []);
        const retained = [];
        records.forEach((record, index) => {
          if (!isLegacyTransactionRecord(moduleName, record)) {
            retained.push(record);
            return;
          }
          const id = buildLegacyStableId(moduleName, record, index);
          const deletedRecord = { ...record, id, updatedAt:stamp, deviceId, syncStatus:'deleted', deleted:true };
          tombstones.push({ moduleName, id, op:'delete', record:deletedRecord, queuedAt:stamp });
          permanentTombstones[`${moduleName}:${id}`] = { moduleName, id, deletedAt:stamp, reason:'Legacy transaction cutoff' };
        });
        zahiStorage.setItem(storageKey, JSON.stringify(retained));
      });
      zahiStorage.setItem('neer_fb_pending_record_queue', JSON.stringify([...oldQueue, ...tombstones]));
      zahiStorage.setItem('neer_permanent_tombstones', JSON.stringify(permanentTombstones));
      zahiStorage.setItem('neer_fb_pending_sync', tombstones.length ? 'true' : zahiStorage.getItem('neer_fb_pending_sync') || 'false');
      zahiStorage.setItem('neer_checkin_date', getLocalISODate());
      zahiStorage.setItem('neer_settings_sync_stamp', stamp);
      zahiStorage.setItem(LEGACY_FRESH_START_AT_KEY, LEGACY_FRESH_START_CUTOFF);
      zahiStorage.removeItem('neer_logged_user');
      zahiStorage.removeItem('neer_legacy_migration_error');
      zahiStorage.setItem('neer_fresh_start_version', 'legacy-cleanup-complete');
      const retainedLogs = safeReadArray('neer_activity_logs', []);
      zahiStorage.setItem('neer_activity_logs', JSON.stringify([...retainedLogs, {
        id:`LOG-MIGRATION-${Date.now()}`, user:'System', action:'Production transaction cleanup', module:'Legacy Migration',
        detail:`Transactions before ${LEGACY_TRANSACTION_DATE_CUTOFF} permanently cleared; master records preserved.`,
        date:getLocalISODate(), time:formatReceiptTime(stamp), createdAt:stamp, updatedAt:stamp, deviceId, syncStatus:'pending', deleted:false
      }].slice(-5000)));
      console.info('[Zahi migration] Transaction cleanup completed safely.', { backupStored:true, tombstones:tombstones.length, masterDataPreserved:true });
    };
    // Zahi: automatic legacy reset disabled for safety (prepareLegacyTransactionCleanup).

    const prepareV013ProductionFreshStart = () => {
      if (zahiStorage.getItem(V013_FRESH_START_MARKER) === 'true') return;
      const stamp = new Date().toISOString();
      const deviceId = zahiStorage.getItem('neer_fb_device_id') || `DEV-${Date.now()}`;
      try {
        const safetyBackup = buildLegacySafetyBackup(stamp);
        delete safetyBackup.rawLocalStorage;
        zahiStorage.setItem('neer_v013_pre_reset_backup', JSON.stringify({ ...safetyBackup, backupType:'V01.3 pre-reset business backup' }));
        zahiStorage.setItem('neer_v013_pre_reset_backup_at', stamp);
      } catch (error) {
        console.warn('[Zahi V01.3] Local pre-reset backup could not be stored; external V01.2 build backup remains available.', error);
      }

      const permanentTombstones = safeReadJSON('neer_permanent_tombstones', {}) || {};
      const preservedQueue = safeReadArray('neer_fb_pending_record_queue', []).filter(item => !V013_BUSINESS_CLOUD_MODULES.includes(item?.moduleName));
      const resetQueue = [];
      const queueDelete = (moduleName, record, index = 0) => {
        const id = buildLegacyStableId(moduleName, record, index);
        const deletedRecord = { ...record, id, updatedAt:stamp, deletedAt:stamp, deviceId, syncStatus:'deleted', deleted:true, permanentDelete:true, deleteReason:'V01.3 production fresh start' };
        permanentTombstones[`${moduleName}:${id}`] = { moduleName, id, deletedAt:stamp, reason:'V01.3 production fresh start', permanent:true };
        resetQueue.push({ moduleName, id, op:'delete', record:deletedRecord, queuedAt:stamp });
      };
      const clearArray = (storageKey, modules) => {
        const records = safeReadArray(storageKey, []);
        records.forEach((record, index) => modules.forEach(moduleName => queueDelete(moduleName, record, index)));
        zahiStorage.setItem(storageKey, '[]');
      };

      clearArray('neer_customers', ['customers','emptyJars']);
      clearArray('neer_orders', ['orders','customerOrders','receipts']);
      clearArray('neer_archived_orders', ['archivedOrders','receipts']);
      clearArray('neer_payments', ['payments','recovery']);
      clearArray('neer_inventory_movements', ['inventoryMovements']);
      clearArray('neer_wholesale_customers', ['wholesaleShops','wholesaleCustomers']);
      clearArray('neer_wholesale_orders', ['wholesaleOrders','receipts']);
      clearArray('neer_expenses', ['expenses']);
      clearArray('neer_fixed_expenses', ['fixedExpenses']);
      clearArray('neer_handovers', ['handovers','cashSheet','riderReports']);
      clearArray('neer_riders', ['riders']);
      clearArray('neer_store_items', ['storeItems']);
      clearArray('neer_store_movements', ['storeMovements']);
      clearArray('neer_suppliers', ['suppliers']);
      clearArray('neer_purchases', ['purchases']);
      clearArray('neer_supplier_payments', ['supplierPayments']);
      clearArray('neer_activity_logs', ['activityLogs']);
      clearArray('neer_recycle_bin', ['recycleBin']);
      clearArray('neer_notifications', ['notifications']);
      clearArray('neer_empty_jar_movements', ['emptyJarMovements']);

      const oldOpening = safeReadJSON('neer_inventory_opening', {}) || {};
      Object.entries(oldOpening).forEach(([key, value], index) => queueDelete('inventoryOpening', { id:key, key, value }, index));
      zahiStorage.setItem('neer_inventory_opening', '{}');

      const previousProducts = safeReadArray('neer_products', DEFAULT_PRODUCTS);
      const defaultIds = new Set(DEFAULT_PRODUCTS.map(product => product.id));
      previousProducts.filter(product => !defaultIds.has(product.id)).forEach((product, index) => queueDelete('products', product, index));
      DEFAULT_PRODUCTS.forEach(product => delete permanentTombstones[`products:${product.id}`]);
      const freshProducts = DEFAULT_PRODUCTS.map(product => ({ ...product, createdAt:stamp, updatedAt:stamp, createdBy:'System', updatedBy:'System', deviceId, syncStatus:'pending', deleted:false }));
      zahiStorage.setItem('neer_products', JSON.stringify(freshProducts));
      freshProducts.forEach(product => resetQueue.push({ moduleName:'products', id:product.id, op:'upsert', record:product, queuedAt:stamp }));

      const previousStaff = safeReadArray('neer_staff', DEFAULT_STAFF);
      const adminStaff = previousStaff.filter(member => String(member.role || '').toLowerCase() === 'admin' && member.deleted !== true);
      previousStaff.filter(member => !adminStaff.includes(member)).forEach((member, index) => queueDelete('staff', member, index));
      const safeAdmins = (adminStaff.length ? adminStaff : [DEFAULT_STAFF[0]]).map(member => ({ ...member, enabled:true, permissions:['*'], updatedAt:stamp, deviceId, syncStatus:'pending', deleted:false }));
      zahiStorage.setItem('neer_staff', JSON.stringify(safeAdmins));
      safeAdmins.forEach(member => resetQueue.push({ moduleName:'staff', id:member.id, op:'upsert', record:member, queuedAt:stamp }));

      const resetLog = { id:`LOG-V013-RESET-${Date.now()}`, user:'System', action:'V01.3 Production Fresh Start', module:'System', detail:'Business transactions and test data cleared; system configuration preserved.', date:getLocalISODate(), time:formatReceiptTime(stamp), createdAt:stamp, updatedAt:stamp, deviceId, syncStatus:'pending', deleted:false };
      zahiStorage.setItem('neer_activity_logs', JSON.stringify([resetLog]));
      resetQueue.push({ moduleName:'activityLogs', id:resetLog.id, op:'upsert', record:resetLog, queuedAt:stamp });

      zahiStorage.setItem('neer_invoice_counter', '1');
      zahiStorage.setItem('neer_deposit_slip_counter', '1');
      zahiStorage.setItem('neer_checkin_date', getLocalISODate());
      zahiStorage.setItem('neer_settings_sync_stamp', stamp);
      zahiStorage.setItem('neer_permanent_tombstones', JSON.stringify(permanentTombstones));
      zahiStorage.setItem('neer_fb_pending_record_queue', JSON.stringify([...preservedQueue, ...resetQueue]));
      zahiStorage.setItem('neer_fb_pending_sync', 'true');
      zahiStorage.removeItem('neer_logged_user');
      zahiStorage.setItem(V013_FRESH_START_AT_KEY, stamp);
      zahiStorage.setItem('neer_fresh_start_version', 'V01.3');
      zahiStorage.setItem(V013_FRESH_START_MARKER, 'true');
      console.info('[Zahi V01.3] Production fresh start completed.', { deletedRecords:resetQueue.filter(item => item.op === 'delete').length, defaultProducts:freshProducts.length, admins:safeAdmins.length });
    };
    // Zahi: automatic legacy reset disabled for safety (prepareV013ProductionFreshStart).
    const prepareV015OfflineFreshStart = () => {
      if (zahiStorage.getItem(V015_OFFLINE_FRESH_MARKER) === 'true') return;
      const stamp = new Date().toISOString();
      const epochId = `offline-${stamp.replace(/[^0-9]/g, '')}`;
      try {
        zahiStorage.setItem('neer_v015_offline_pre_clear_backup', JSON.stringify(buildLegacySafetyBackup(stamp)));
        zahiStorage.setItem('neer_v015_offline_pre_clear_backup_at', stamp);
      } catch (error) {
        console.warn('[Zahi V01.5 Offline Fresh] Local backup could not be stored before clearing.', error);
      }
      const safeStaff = (() => {
        const existing = safeReadArray('neer_staff', DEFAULT_STAFF);
        const admins = existing.filter(member => member && (member.role === 'Admin' || member.user === 'admin'));
        return (admins.length ? admins : [DEFAULT_STAFF[0]]).map(member => ({
          ...member,
          role:'Admin',
          enabled:true,
          permissions:['*'],
          deleted:false,
          updatedAt:stamp,
          syncStatus:'local'
        }));
      })();
      [
        'neer_customers','neer_orders','neer_payments','neer_expenses','neer_fixed_expenses','neer_products',
        'neer_riders','neer_archived_orders','neer_handovers','neer_inventory_movements','neer_wholesale_customers',
        'neer_wholesale_orders','neer_store_items','neer_store_movements','neer_suppliers','neer_purchases',
        'neer_supplier_payments','neer_activity_logs','neer_empty_jar_movements','neer_recycle_bin','neer_notifications',
        'neer_devices'
      ].forEach(key => zahiStorage.setItem(key, '[]'));
      zahiStorage.setItem('neer_staff', JSON.stringify(safeStaff));
      zahiStorage.setItem('neer_inventory_opening', '{}');
      zahiStorage.setItem('neer_invoice_counter', '1');
      zahiStorage.setItem('neer_deposit_slip_counter', '1');
      zahiStorage.setItem('neer_checkin_date', getLocalISODate());
      ['neer_fb_project_id','neer_fb_api_key','neer_fb_auth_domain','neer_fb_last_sync','neer_fb_sync_debug','neer_fb_last_runtime_project'].forEach(key => zahiStorage.removeItem(key));
      zahiStorage.setItem('neer_fb_online', 'false');
      zahiStorage.setItem('neer_fb_pending_sync', 'false');
      zahiStorage.setItem('neer_fb_pending_record_queue', '[]');
      zahiStorage.setItem('neer_fb_uploaded_count', '0');
      zahiStorage.setItem('neer_fb_downloaded_count', '0');
      zahiStorage.setItem(V013_FRESH_START_AT_KEY, stamp);
      zahiStorage.setItem(V015_OFFLINE_FRESH_AT_KEY, stamp);
      zahiStorage.setItem(V015_DATA_EPOCH_KEY, epochId);
      zahiStorage.setItem(V015_OFFLINE_FRESH_MARKER, 'true');
      zahiStorage.setItem('neer_fresh_start_version', 'V01.5 Offline Fresh Start');
      console.info('[Zahi V01.5 Offline Fresh] Business database cleared and Offline Mode forced.', { epochId, stamp });
    };
    // Zahi: automatic legacy reset disabled for safety (prepareV015OfflineFreshStart).
    const prepareV444FactoryReset = () => {
      if (zahiStorage.getItem(V444_FACTORY_RESET_MARKER) === 'true') return;
      const stamp = new Date().toISOString();
      const epochId = `v444-${stamp.replace(/[^0-9]/g, '')}`;
      try {
        zahiStorage.setItem('neer_v444_pre_reset_backup', JSON.stringify(buildLegacySafetyBackup(stamp)));
        zahiStorage.setItem('neer_v444_pre_reset_backup_at', stamp);
      } catch (error) {
        console.warn('[Zahi V444] Local backup could not be stored before factory reset.', error);
      }
      const safeStaff = (() => {
        const existing = safeReadArray('neer_staff', DEFAULT_STAFF);
        const admins = existing.filter(member => member && (member.role === 'Admin' || member.user === 'admin'));
        return (admins.length ? admins : [DEFAULT_STAFF[0]]).map(member => ({
          ...member,
          role:'Admin',
          enabled:true,
          permissions:['*'],
          deleted:false,
          updatedAt:stamp,
          syncStatus:'local'
        }));
      })();
      [
        'neer_customers','neer_orders','neer_payments','neer_expenses','neer_fixed_expenses','neer_products',
        'neer_riders','neer_archived_orders','neer_handovers','neer_inventory_movements','neer_wholesale_customers',
        'neer_wholesale_orders','neer_store_items','neer_store_movements','neer_suppliers','neer_purchases',
        'neer_supplier_payments','neer_activity_logs','neer_empty_jar_movements','neer_recycle_bin','neer_notifications',
        'neer_devices','neer_routes','neer_route_areas','neer_permissions_cache'
      ].forEach(key => zahiStorage.setItem(key, '[]'));
      zahiStorage.setItem('neer_staff', JSON.stringify(safeStaff));
      zahiStorage.setItem('neer_inventory_opening', '{}');
      zahiStorage.setItem('neer_invoice_counter', '1');
      zahiStorage.setItem('neer_deposit_slip_counter', '1');
      zahiStorage.setItem('neer_checkin_date', getLocalISODate());
      [
        'neer_fb_project_id','neer_fb_api_key','neer_fb_auth_domain','neer_fb_storage_bucket','neer_fb_app_id',
        'neer_fb_sender_id','neer_fb_measurement_id','neer_fb_last_sync','neer_fb_sync_debug','neer_fb_last_runtime_project'
      ].forEach(key => zahiStorage.removeItem(key));
      zahiStorage.setItem('neer_fb_online', 'false');
      zahiStorage.setItem('neer_fb_pending_sync', 'false');
      zahiStorage.setItem('neer_fb_pending_record_queue', '[]');
      zahiStorage.setItem('neer_fb_uploaded_count', '0');
      zahiStorage.setItem('neer_fb_downloaded_count', '0');
      zahiStorage.setItem(V013_FRESH_START_AT_KEY, stamp);
      zahiStorage.setItem(V015_OFFLINE_FRESH_AT_KEY, stamp);
      zahiStorage.setItem(V015_DATA_EPOCH_KEY, epochId);
      zahiStorage.setItem(V444_FACTORY_RESET_AT_KEY, stamp);
      zahiStorage.setItem(V444_FACTORY_RESET_MARKER, 'true');
      zahiStorage.setItem('neer_fresh_start_version', 'V444');
      console.info('[Zahi V444] Factory reset completed. Offline mode active and cloud parameters cleared.', { epochId, stamp });
    };
    // Zahi: automatic legacy reset disabled for safety (prepareV444FactoryReset).

    function App() {
      const [activeTab, setActiveTab] = useState('dashboard'); 
      const [salesDeskMode, setSalesDeskMode] = useState('dispatch');
      const [expenseSubTab, setExpenseSubTab] = useState('daily');
      const [dangerSubTab, setDangerSubTab] = useState('selective-delete');
      const [settingsSubTab, setSettingsSubTab] = useState('staff-permissions');
      const [storeSubTab, setStoreSubTab] = useState('items');
      const [supplierSubTab, setSupplierSubTab] = useState('register');
      const [reportType, setReportType] = useState('daily'); 
      const [dashboardRange, setDashboardRange] = useState('Today');
      const [globalSearch, setGlobalSearch] = useState('');
      const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
      const [quickActionOpen, setQuickActionOpen] = useState(false);
      const [quickActionSearch, setQuickActionSearch] = useState('');
      const [activitySearch, setActivitySearch] = useState('');
      const [compactTables, setCompactTables] = useState(() => zahiStorage.getItem('neer_compact_tables') !== 'false');
      const [themePreference, setThemePreference] = useState(() => zahiStorage.getItem('neer_theme_preference') || 'Light');
      const [hideCompletedRoute, setHideCompletedRoute] = useState(true);
      const [routeSearchText, setRouteSearchText] = useState('');
      const [reprintSearchQuery, setReprintSearchQuery] = useState('');
      const [adminRecordDate, setAdminRecordDate] = useState(() => getLocalISODate());
      const [adminRecordType, setAdminRecordType] = useState('All');
      const [adminRecordSearch, setAdminRecordSearch] = useState('');
      const [adminSelectedRecords, setAdminSelectedRecords] = useState({});

      // Dispatch Tab - Quick Registration States
      const [quickRegName, setQuickRegName] = useState('');
      const [quickRegPhone, setQuickRegPhone] = useState('');
      const [quickRegAddress, setQuickRegAddress] = useState('');
      const [quickRegRoute, setQuickRegRoute] = useState('');
      const [quickRegEmpties, setQuickRegEmpties] = useState(0);
      const [quickRegProductId, setQuickRegProductId] = useState('prod-19l');

      const [manualPhone, setManualPhone] = useState('');
      const [manualName, setManualName] = useState('');
      const [manualAddress, setManualAddress] = useState('');
      const [manualRouteArea, setManualRouteArea] = useState('General Route');
      const [manualStartingEmpties, setManualStartingEmpties] = useState(0);
      const [manualRiderId, setManualRiderId] = useState('');
      const [selectedRouteRiderId, setSelectedRouteRiderId] = useState('');
      const [manualSuggestions, setManualSuggestions] = useState([]);
      const [showManualSugg, setShowManualSugg] = useState(false);
      const [activeSuggIdx, setActiveSuggIdx] = useState(-1);
      const [dispatchRouteSuggestions, setDispatchRouteSuggestions] = useState([]);

      const [invoiceCounter, setInvoiceCounter] = useState(() => {
        const local = zahiStorage.getItem('neer_invoice_counter');
        return local !== null ? Number(local) : 1;
      });
      const [depositSlipCounter, setDepositSlipCounter] = useState(() => {
        const local = zahiStorage.getItem('neer_deposit_slip_counter');
        return local !== null ? Number(local) : 1;
      });

      // Simple sequential retail formatting.
      const formatInvoiceId = (num) => {
        return `NR${Number(num || 1).toString().padStart(3, '0')}`;
      };
      const formatDepositSlipId = (num) => {
        return `ds${Number(num || 1).toString().padStart(2, '0')}`;
      };

      const formatReceiptDate = (value) => {
        const text = String(value || '');
        return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text.split('-').reverse().join('-') : text;
      };

      const [counterCart, setCounterCart] = useState([]);
      const [counterSearchQuery, setCounterSearchQuery] = useState('');
      const [counterDiscount, setCounterDiscount] = useState(0);
      const [counterDiscountMode, setCounterDiscountMode] = useState('Rs');
      const [counterPaymentMethod, setCounterPaymentMethod] = useState('Received'); 
      const [counterTenderedAmount, setCounterTenderedAmount] = useState('');
      const [counterCustId, setCounterCustId] = useState(''); 
      
      // Dynamic Print payload structure (supports 'invoice' or 'ledger' templates on POS-80 width)
      const [printData, setPrintData] = useState(null); 
      
      // On-screen thermal receipt review state
      const [activeReceiptPreview, setActiveReceiptPreview] = useState(null);

      // Live Cloud Online States
      const [fbProjectId, setFbProjectId] = useState(() => zahiStorage.getItem('neer_fb_project_id') || '');
      const [fbApiKey, setFbApiKey] = useState(() => zahiStorage.getItem('neer_fb_api_key') || '');
      const [fbAuthDomain, setFbAuthDomain] = useState(() => zahiStorage.getItem('neer_fb_auth_domain') || '');
      const [isCloudOnline, setIsCloudOnline] = useState(() => zahiStorage.getItem('neer_fb_online') === 'true');
      const [cloudStatus, setCloudStatus] = useState(() => zahiStorage.getItem('neer_fb_online') === 'true' ? 'Cloud Mode ON' : 'Offline Mode Active');
      const [cloudLastSync, setCloudLastSync] = useState(() => zahiStorage.getItem('neer_fb_last_sync') || '');
      const [cloudError, setCloudError] = useState('');
      const [cloudBusy, setCloudBusy] = useState(false);
      const [cloudUploadedCount, setCloudUploadedCount] = useState(() => Number(zahiStorage.getItem('neer_fb_uploaded_count')) || 0);
      const [cloudDownloadedCount, setCloudDownloadedCount] = useState(() => Number(zahiStorage.getItem('neer_fb_downloaded_count')) || 0);
      const [syncDebugInfo, setSyncDebugInfo] = useState(() => safeReadJSON('neer_fb_sync_debug', {
        lastUploadModule:'-', lastDownloadModule:'-', lastRecordId:'-', lastError:'', pendingQueueCount:0, connectedDevicesCount:0, listenerActive:false
      }) || {});
      const [dataRefreshTick, setDataRefreshTick] = useState(0);
      const [companySettings, setCompanySettings] = useState(() => {
        const saved = safeReadJSON('neer_company_settings', DEFAULT_COMPANY_SETTINGS) || {};
        const fixBrand = (value, fallback) => (!value || /M&U|M & U|mandu/i.test(String(value))) ? fallback : value;
        return { ...DEFAULT_COMPANY_SETTINGS, ...saved,
          softwareName: 'Zahi Water Management',
          softwareBrand: 'Zahi Apps',
          poweredBy: fixBrand(saved.poweredBy, 'Powered by Zahi Apps'),
          supportEmail: fixBrand(saved.supportEmail, ''),
          companyName: fixBrand(saved.companyName, 'Neer Drinking Water') };
      });
      const [printSettings, setPrintSettings] = useState(() => {
        const saved = safeReadJSON('neer_print_settings', DEFAULT_PRINT_SETTINGS) || {};
        const legacyFooter = saved.footerLine1 === 'T&C: Kindly verify all items and quantities before checkout.' &&
          (!saved.footerLine3 || saved.footerLine2 === 'Thank you for choosing NEER.');
        return {
          ...DEFAULT_PRINT_SETTINGS,
          ...saved,
          ...(legacyFooter ? {
            footerLine1: DEFAULT_PRINT_SETTINGS.footerLine1,
            footerLine2: 'T&C: Kindly verify all items and quantities before checkout.',
            footerLine3: saved.footerLine2 || 'Thank you for choosing NEER.',
            showFooterLine3: true
          } : {}),
          footerLine1:DEFAULT_PRINT_SETTINGS.footerLine1,
          showFooterLine1:true,
          ...(/M&U/.test(String(saved.headerLine1 || '')) ? { headerLine1:'Neer Drinking Water' } : {}),
          ...(/M&U/.test(String(saved.headerText || '')) ? { headerText:'Neer Drinking Water' } : {})
        };
      });
      const [categorySettings, setCategorySettings] = useState(() => safeReadJSON('neer_category_settings', DEFAULT_CATEGORY_SETTINGS));
      const [devices, setDevices] = useState(() => safeReadArray('neer_devices', []));
      const [deviceRegistrationOpen, setDeviceRegistrationOpen] = useState(false);
      const [deviceRegistrationName, setDeviceRegistrationName] = useState('');
      const [deviceRegistrationType, setDeviceRegistrationType] = useState('Office PC');
      const [deviceRegistrationRole, setDeviceRegistrationRole] = useState('Worker');
      const [recycleBin, setRecycleBin] = useState(() => safeReadArray('neer_recycle_bin', []));
      const [notifications, setNotifications] = useState(() => safeReadArray('neer_notifications', []));

      const [customers, setCustomers] = useState(() => {
        return safeReadArray('neer_customers', []);
      });

      const [orders, setOrders] = useState(() => {
        return safeReadArray('neer_orders', []);
      });

      const [payments, setPayments] = useState(() => {
        return safeReadArray('neer_payments', []);
      });

      const [expenses, setExpenses] = useState(() => {
        return safeReadArray('neer_expenses', []);
      });

      const [fixedExpenses, setFixedExpenses] = useState(() => {
        return safeReadArray('neer_fixed_expenses', []);
      });

      const [products, setProducts] = useState(() => {
        if (zahiStorage.getItem('neer_products') === null) return DEFAULT_PRODUCTS.map(product => ({ ...product }));
        return safeReadArray('neer_products', []);
      });

      const [inventoryOpening, setInventoryOpening] = useState(() => safeReadJSON('neer_inventory_opening', DEFAULT_INVENTORY_OPENING));
      const [inventoryMovements, setInventoryMovements] = useState(() => safeReadArray('neer_inventory_movements', []));
      const [inventoryProductId, setInventoryProductId] = useState('prod-19l');
      const [inventoryUnit, setInventoryUnit] = useState('Pack');
      const [inventoryQty, setInventoryQty] = useState('');
      const [inventoryNote, setInventoryNote] = useState('');
      const [inventoryReason, setInventoryReason] = useState('Damage');
      const [inventoryAction, setInventoryAction] = useState('Stock In');
      const [inventoryLedgerProduct, setInventoryLedgerProduct] = useState('All');
      const [inventoryLedgerFrom, setInventoryLedgerFrom] = useState('');
      const [inventoryLedgerTo, setInventoryLedgerTo] = useState('');
      const [inventoryLedgerType, setInventoryLedgerType] = useState('All');

      const [wholesaleCustomers, setWholesaleCustomers] = useState(() => safeReadArray('neer_wholesale_customers', []));
      const [wholesaleOrders, setWholesaleOrders] = useState(() => safeReadArray('neer_wholesale_orders', []));
      const [wholesaleSearch, setWholesaleSearch] = useState('');
      const [wholesaleEditingId, setWholesaleEditingId] = useState('');
      const [wholesaleForm, setWholesaleForm] = useState({ businessName:'', ownerName:'', mobile:'', whatsapp:'', businessType:'Shop', address:'', area:'', map:'', paymentType:'Cash', creditLimit:0, status:'Active', notes:'' });
      const [wholesaleOrderForm, setWholesaleOrderForm] = useState({ shopId:'', productId:'prod-500ml', unit:'Pack', qty:1, freeQty:0, rate:25, discount:0, paid:0, status:'Pending', paymentMethod:'Spot Cash' });
      const [wholesaleDiscountMode, setWholesaleDiscountMode] = useState('Rs');
      const [wholesaleCart, setWholesaleCart] = useState([]);
      const [wholesaleOrderSearch, setWholesaleOrderSearch] = useState('');
      const [wholesaleOrderStatusFilter, setWholesaleOrderStatusFilter] = useState('All');
      const [wholesaleOrderDate, setWholesaleOrderDate] = useState(() => getLocalISODate());
      const [wholesalePaymentDate, setWholesalePaymentDate] = useState(() => getLocalISODate());
      const [wholesaleSubTab, setWholesaleSubTab] = useState('register');
      const [distributors, setDistributors] = useState(() => safeReadArray('mu_distributors', []));
      const [distributorOrders, setDistributorOrders] = useState(() => safeReadArray('mu_distributor_orders', []));
      const [distributorPayments, setDistributorPayments] = useState(() => safeReadArray('mu_distributor_payments', []));
      const [distributorPrices, setDistributorPrices] = useState(() => safeReadJSON('mu_distributor_prices', {}));
      const [distributionSubTab, setDistributionSubTab] = useState('master');
      const [distributorEditingId, setDistributorEditingId] = useState('');
      const [distributorForm, setDistributorForm] = useState(DEFAULT_DISTRIBUTOR_FORM);
      const [distributorSearch, setDistributorSearch] = useState('');
      const [distributorOrderSearch, setDistributorOrderSearch] = useState('');
      const [distributorOrderDate, setDistributorOrderDate] = useState(() => getLocalISODate());
      const [distributorOrderForm, setDistributorOrderForm] = useState({ distributorId:'', productId:'prod-500ml', unit:'Pack', qty:1, freeQty:0, rate:0, discount:0, paid:0, status:'Pending', paymentMethod:'Credit' });
      const [distributorDiscountMode, setDistributorDiscountMode] = useState('Rs');
      const [distributorCart, setDistributorCart] = useState([]);
      const [distributorPayDistributorId, setDistributorPayDistributorId] = useState('');
      const [distributorPayInvoiceId, setDistributorPayInvoiceId] = useState('');
      const [distributorPayAmount, setDistributorPayAmount] = useState('');
      const [distributorPayMethod, setDistributorPayMethod] = useState('Cash');
      const [distributorPayNotes, setDistributorPayNotes] = useState('');
      const [distributorLedgerId, setDistributorLedgerId] = useState('');

      const [storeItems, setStoreItems] = useState(() => safeReadArray('neer_store_items', DEFAULT_STORE_ITEMS));
      const [storeMovements, setStoreMovements] = useState(() => safeReadArray('neer_store_movements', []));
      const [suppliers, setSuppliers] = useState(() => safeReadArray('neer_suppliers', []));
      const [purchases, setPurchases] = useState(() => safeReadArray('neer_purchases', []));
      const [supplierPayments, setSupplierPayments] = useState(() => safeReadArray('neer_supplier_payments', []));
      const [activityLogs, setActivityLogs] = useState(() => safeReadArray('neer_activity_logs', []));
      const [lastBackupAt, setLastBackupAt] = useState(() => zahiStorage.getItem('neer_last_backup_at') || '');
      const zahiBackupBuilderRef = useRef(null);
      const [zahiBackupInfo, setZahiBackupInfo] = useState(null);
      const refreshZahiBackupInfo = async () => { try { if (window.zahiNative?.backupInfo) setZahiBackupInfo(await window.zahiNative.backupInfo()); } catch (error) { console.warn('[Zahi backup] info failed', error); } };
      const runZahiAutoBackup = async (force = false) => {
        if (!window.zahiNative?.saveBackup || !zahiBackupBuilderRef.current) return { ok:false };
        const now = new Date();
        const today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
        if (!force && zahiStorage.getItem('zahi_last_auto_backup_day') === today) return { ok:true, skipped:true };
        try {
          const stamp = now.toISOString();
          const data = zahiBackupBuilderRef.current('AutoDailyBackup', stamp);
          const zipBlob = createStoredZipBlob('backup.json', JSON.stringify(data));
          const bytes = new Uint8Array(await zipBlob.arrayBuffer());
          const result = await window.zahiNative.saveBackup(`Zahi-Water-AutoBackup-${today}.zip`, bytes);
          if (result?.ok) {
            zahiStorage.setItem('zahi_last_auto_backup_day', today);
            zahiStorage.setItem('neer_last_backup_at', stamp);
            setLastBackupAt(stamp);
          }
          return result || { ok:false };
        } catch (error) {
          console.error('[Zahi backup] auto backup failed', error);
          return { ok:false, error:String(error?.message || error) };
        }
      };
      const runZahiAutoBackupRef = useRef(runZahiAutoBackup);
      runZahiAutoBackupRef.current = runZahiAutoBackup;
      useEffect(() => {
        if (!window.zahiNative) return undefined;
        const first = setTimeout(() => runZahiAutoBackupRef.current(false), 8000);
        const timer = setInterval(() => runZahiAutoBackupRef.current(false), 20 * 60 * 1000);
        const offClose = window.zahiNative.onBeforeClose?.(async () => {
          try { await runZahiAutoBackupRef.current(true); } finally { window.zahiNative.closeNow(); }
        });
        refreshZahiBackupInfo();
        return () => { clearTimeout(first); clearInterval(timer); if (typeof offClose === 'function') offClose(); };
      }, []);
      const [storeSearch, setStoreSearch] = useState('');
      const [supplierSearch, setSupplierSearch] = useState('');
      const [purchaseReportDate, setPurchaseReportDate] = useState(() => getLocalISODate());
      const [storeItemEditingId, setStoreItemEditingId] = useState('');
      const [storeItemForm, setStoreItemForm] = useState({ name:'', category:'Bottle / Packaging', unit:'Piece', openingStock:0, purchasePrice:0, supplierId:'', lowStockLevel:10, active:true });
      const [storeMovementForm, setStoreMovementForm] = useState({ itemId:'', type:'Stock In / Purchase', qty:1, unitPrice:0, notes:'' });
      const [supplierEditingId, setSupplierEditingId] = useState('');
      const [supplierForm, setSupplierForm] = useState({ name:'', contactPerson:'', mobile:'', address:'', openingBalance:0, notes:'', active:true });
      const [purchaseForm, setPurchaseForm] = useState({ date:getLocalISODate(), invoiceNo:'', supplierId:'', itemId:'', qty:1, price:0, discount:0, paidAmount:0, paymentMethod:'Cash', notes:'' });
      const [supplierPaymentForm, setSupplierPaymentForm] = useState({ supplierId:'', amount:'', paymentMethod:'Cash', notes:'' });

      const [staff, setStaff] = useState(() => {
        return normalizeStaffWithAdminFallback(safeReadArray('neer_staff', DEFAULT_STAFF));
      });

      const [archivedOrders, setArchivedOrders] = useState(() => {
        return safeReadArray('neer_archived_orders', []);
      });

      const [handovers, setHandovers] = useState(() => {
        return safeReadArray('neer_handovers', []);
      });

      const [currentUser, setCurrentUser] = useState(() => {
        let saved = null;
        try { saved = JSON.parse(sessionStorage.getItem('neer_logged_user') || 'null'); } catch (error) { saved = null; }
        zahiStorage.removeItem('neer_logged_user');
        if (!saved?.user) return null;
        const savedStaff = normalizeStaffWithAdminFallback(safeReadArray('neer_staff', DEFAULT_STAFF));
        const matched = savedStaff.find(member => member.deleted !== true && String(member.user || '').toLowerCase() === String(saved.user || '').toLowerCase() && member.enabled !== false);
        return matched ? { id:matched.id, user:matched.user, role:matched.role, permissions:matched.permissions || [] } : null;
      });

      const [loginUser, setLoginUser] = useState('');
      const [loginPass, setLoginPass] = useState('');
      const [loginError, setLoginError] = useState('');
      const currentUserRef = useRef(null);
      const [setupForm, setSetupForm] = useState({ plant:'', user:'', pass:'', pass2:'' });
      const [loginMode, setLoginMode] = useState('email');
      const [loginBusy, setLoginBusy] = useState('');
      const [loginPass2, setLoginPass2] = useState('');
      const [sidebarCollapsed, setSidebarCollapsed] = useState(() => zahiStorage.getItem('zahi_sidebar_collapsed') === '1');
      const [khataCustomerId, setKhataCustomerId] = useState('');
      const [guaranteeDraft, setGuaranteeDraft] = useState('');
      const [billMonth, setBillMonth] = useState(() => getLocalISODate().slice(0, 7));
      const [billRoute, setBillRoute] = useState('All');
      const [billSearch, setBillSearch] = useState('');
      const [billOnlyDue, setBillOnlyDue] = useState(false);
      const [routeSearch, setRouteSearch] = useState('');
      const [routeView, setRouteView] = useState('pending');
      const [custView, setCustView] = useState('all');
      const [custFormOpen, setCustFormOpen] = useState(false);
      const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
      const [mobileEditScreens, setMobileEditScreens] = useState(false);
      const [myScreensTick, setMyScreensTick] = useState(0);
      const zxCustomerCountRef = useRef(customers.length);
      useEffect(() => {
        if (customers.length > zxCustomerCountRef.current && custFormOpen) setCustFormOpen(false);
        zxCustomerCountRef.current = customers.length;
      }, [customers.length]);

      const [editingProductId, setEditingProductId] = useState(null);
      const [editProdName, setEditProdName] = useState('');
      const [editProdRetail, setEditProdRetail] = useState('');
      const [editProdSingle, setEditProdSingle] = useState('');
      const [editProdCost, setEditProdCost] = useState('');
      const [editProdPackUnits, setEditProdPackUnits] = useState('');
      const [productMasterForm, setProductMasterForm] = useState({ ...EMPTY_PRODUCT_MASTER });
      const [productSearch, setProductSearch] = useState('');
      const [productStatusFilter, setProductStatusFilter] = useState('All');
      const [productCategoryFilter, setProductCategoryFilter] = useState('All');
      const [productSort, setProductSort] = useState('name-asc');
      const [viewProduct, setViewProduct] = useState(null);
      const productImportRef = useRef(null);

      const [checkinDate, setCheckinDate] = useState(() => {
        const saved = zahiStorage.getItem('neer_checkin_date');
        return /^\d{4}-\d{2}-\d{2}$/.test(String(saved || '')) ? saved : getLocalISODate();
      });

      const [checkinStates, setCheckinStates] = useState({});
      const [tempGallons, setTempGallons] = useState({});
      const [toast, setToast] = useState({ visible: false, message: '', type: 'success' });
      const [selectedCheckinRoute, setSelectedCheckinRoute] = useState('All');

      const [custSearch, setCustSearch] = useState('');
      const [areaFilter, setAreaFilter] = useState('All');
      const [newCustName, setNewCustName] = useState('');
      const [newCustPhone, setNewCustPhone] = useState('');
      const [newCustAddress, setNewCustAddress] = useState('');
      const [newCustArea, setNewCustArea] = useState('');
      const [newCustEmpties, setNewCustEmpties] = useState(0);
      const [newCustCredit, setNewCustCredit] = useState(0);
      const [areaSuggestions, setAreaSuggestions] = useState([]);

      const [editCustomerModalOpen, setEditCustomerModalOpen] = useState(false);
      const [activeCustomerToEdit, setActiveCustomerToEdit] = useState(null);
      const [editCustomerName, setEditCustomerName] = useState('');
      const [editCustomerPhone, setEditCustomerPhone] = useState('');
      const [editCustomerAddress, setEditCustomerAddress] = useState('');
      const [editCustomerArea, setEditCustomerArea] = useState('');
      const [editCustomerEmpties, setEditCustomerEmpties] = useState(0);
      const [gallonSearchQuery, setGallonSearchQuery] = useState('');
      const [emptyJarMovements, setEmptyJarMovements] = useState(() => safeReadArray('neer_empty_jar_movements', []));
      const [emptyJarAdjustCustomerId, setEmptyJarAdjustCustomerId] = useState('');
      const [emptyJarAdjustType, setEmptyJarAdjustType] = useState('Receive Empty Jar');
      const [emptyJarAdjustQty, setEmptyJarAdjustQty] = useState('');
      const [emptyJarAdjustNotes, setEmptyJarAdjustNotes] = useState('');

      const [orderCustId, setOrderCustId] = useState('');
      const [orderProdId, setOrderProdId] = useState('prod-19l');
      const [orderQty, setOrderQty] = useState(1);
      const [orderFreeQty, setOrderFreeQty] = useState(0);
      const [orderTime, setOrderTime] = useState('');
      const [orderPriority, setOrderPriority] = useState('Normal');
      const [deliveryFilter, setDeliveryFilter] = useState('All');

      const [payCustId, setPayCustId] = useState('');
      const [payAmount, setPayAmount] = useState('');
      const [payNotes, setPayNotes] = useState('');
      const [payCollectionMode, setPayCollectionMode] = useState('Counter Cash');
      const [payRiderId, setPayRiderId] = useState('');
      const [ledgerLookupId, setLedgerLookupId] = useState('');
      const [wholesalePayShopId, setWholesalePayShopId] = useState('');
      const [wholesalePayInvoiceId, setWholesalePayInvoiceId] = useState('');
      const [wholesalePayAmount, setWholesalePayAmount] = useState('');
      const [wholesalePayMethod, setWholesalePayMethod] = useState('Counter Cash');
      const [wholesalePayNotes, setWholesalePayNotes] = useState('');
      const [wholesaleLedgerShopId, setWholesaleLedgerShopId] = useState('');

      const [settleModalOpen, setSettleModalOpen] = useState(false);
      const [activeOrderToSettle, setActiveOrderToSettle] = useState(null);
      const [returnedEmptiesCount, setReturnedEmptiesCount] = useState(0);
      const [settlePaymentType, setSettlePaymentType] = useState('Received');
      const [settlementRiderId, setSettlementRiderId] = useState('');
      const [settlementRecoveryAmount, setSettlementRecoveryAmount] = useState(0);

      const [adjustEmptiesOpen, setAdjustEmptiesOpen] = useState(false);
      const [activeCustomerToAdjust, setActiveCustomerToAdjust] = useState(null);
      const [directEmptiesCount, setDirectEmptiesCount] = useState(0);

      const [expCategory, setExpCategory] = useState('Fuel / Diesel');
      const [expAmount, setExpAmount] = useState('');
      const [expDesc, setExpDesc] = useState('');
      const [expOwnerType, setExpOwnerType] = useState('Staff');
      const [expStaffUser, setExpStaffUser] = useState('admin');
      const [expRiderId, setExpRiderId] = useState('');

      const [fixedExpCategory, setFixedExpCategory] = useState('Factory Rent (Monthly)');
      const [fixedExpAmount, setFixedExpAmount] = useState('');
      const [fixedExpMonth, setFixedExpMonth] = useState('');

      const [prodKey, setProdKey] = useState('');
      const [prodName, setProdName] = useState('');
      const [prodRetail, setProdRetail] = useState('');
      const [prodCost, setProdCost] = useState('');
      const [prodPackUnits, setProdPackUnits] = useState('12');

      const [staffUser, setStaffUser] = useState('');
      const [staffPass, setStaffPass] = useState('');
      const [staffRole, setStaffRole] = useState('Staff');
      const [staffEnabled, setStaffEnabled] = useState(true);
      const [staffPermissions, setStaffPermissions] = useState(DEFAULT_STAFF_PERMISSIONS);
      const [staffMobileScreens, setStaffMobileScreens] = useState([]);
      const [staffBusy, setStaffBusy] = useState(false);
      const [editingStaffId, setEditingStaffId] = useState('');

      const [riders, setRiders] = useState(() => safeReadArray('neer_riders', DEFAULT_RIDERS));
      const [riderName, setRiderName] = useState('');
      const [riderPhone, setRiderPhone] = useState('');
      const [riderVehicle, setRiderVehicle] = useState('');
      const [editingRiderId, setEditingRiderId] = useState(null);
      const [riderReportDate, setRiderReportDate] = useState(() => getLocalISODate());
      const [riderCashInputs, setRiderCashInputs] = useState({});

      const [passTargetUser, setPassTargetUser] = useState('');
      const [passNewValue, setPassNewValue] = useState('');

      const [selectedCustomerIds, setSelectedCustomerIds] = useState({});

      const [reportStart, setReportStart] = useState(() => getLocalISODate());
      const [reportEnd, setReportEnd] = useState(() => getLocalISODate());
      const [appliedReportStart, setAppliedReportStart] = useState(() => getLocalISODate());
      const [appliedReportEnd, setAppliedReportEnd] = useState(() => getLocalISODate());
      const [reportFilterType, setReportFilterType] = useState('All');

      const [directOverrideCustId, setDirectOverrideCustId] = useState('');
      const [directOverrideCredit, setDirectOverrideCredit] = useState('');
      const [directOverrideEmpties, setDirectOverrideEmpties] = useState('');

      const [modal, setModal] = useState({
        visible: false,
        title: '',
        message: '',
        type: 'info', 
        onConfirm: null,
        onCancel: null,
        showCancel: true
      });
      const [adminEditModal, setAdminEditModal] = useState({ visible:false, record:null, date:'', amount:'', status:'Delivered', payment:'Cash' });

      const previousTabRef = useRef(activeTab);
      const previousSalesModeRef = useRef(salesDeskMode);
      const cloudRuntimeRef = useRef({ app: null, db: null, modules: null, syncTimer: null, isSyncing: false, isConnecting: false, remoteApplying: false, listenerUnsubscribe: null, bootstrapDone: false, nextReconnectAt: 0 });

      useEffect(() => {
        const applyTheme = () => {
          const mode = String(themePreference || 'Light');
          const resolved = mode === 'Auto' ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : (mode === 'Dark' ? 'dark' : 'light');
          const accentMap = { Light:'turquoise', Dark:'turquoise', Auto:'turquoise', Ocean:'ocean', Emerald:'emerald', Purple:'purple', Sunset:'sunset' };
          document.documentElement.setAttribute('data-theme', resolved === 'dark' ? 'dark' : 'light');
          document.documentElement.setAttribute('data-accent', accentMap[mode] || 'turquoise');
          zahiStorage.setItem('neer_theme_preference', mode);
        };
        applyTheme();
        const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
        if (media && themePreference === 'Auto') {
          media.addEventListener?.('change', applyTheme);
          return () => media.removeEventListener?.('change', applyTheme);
        }
      }, [themePreference]);
      const liveSyncRef = useRef({ moduleMaps: {}, scanReady: false, queueTimer: null });
      const resetCounterSaleDraft = () => {
        setCounterCart([]);
        setCounterSearchQuery('');
        setCounterDiscount(0);
        setCounterDiscountMode('Rs');
        setCounterPaymentMethod('Received');
        setCounterTenderedAmount('');
        setCounterCustId('');
        setActiveReceiptPreview(null);
        setPrintData(null);
      };

      useEffect(() => {
        const previousTab = previousTabRef.current;
        if (previousTab !== activeTab) {
          if (previousTab === 'counter-sale') resetCounterSaleDraft();
          if (previousTab === 'dispatch') {
            resetCounterSaleDraft();
            setQuickRegName(''); setQuickRegPhone(''); setQuickRegAddress(''); setQuickRegRoute(''); setQuickRegEmpties(0);
            setManualPhone(''); setManualName(''); setManualAddress(''); setManualRouteArea('General Route'); setManualStartingEmpties(0); setManualRiderId('');
            setOrderCustId(''); setOrderProdId('prod-19l'); setOrderQty(1); setOrderFreeQty(0); setOrderTime(''); setOrderPriority('Normal');
          }
          if (previousTab === 'ledger') {
            setPayCustId(''); setPayAmount(''); setPayNotes(''); setPayCollectionMode('Counter Cash'); setPayRiderId(''); setLedgerLookupId('');
            setWholesalePayShopId(''); setWholesalePayInvoiceId(''); setWholesalePayAmount(''); setWholesalePayMethod('Counter Cash'); setWholesalePayNotes(''); setWholesaleLedgerShopId('');
          }
          if (previousTab === 'customers') {
            setNewCustName(''); setNewCustPhone(''); setNewCustAddress(''); setNewCustArea(''); setNewCustEmpties(0); setNewCustCredit(0); setCustSearch(''); setAreaFilter('All');
          }
          if (previousTab === 'expenses') {
            setExpAmount(''); setExpDesc(''); setExpRiderId(''); setFixedExpAmount(''); setFixedExpMonth('');
          }
          if (previousTab === 'products') {
            setProdKey(''); setProdName(''); setProdRetail(''); setProdCost(''); setProdPackUnits('12'); setEditProdSingle(''); setEditProdPackUnits(''); setEditingProductId(null);
          }
          if (previousTab === 'wholesale') { resetWholesaleForm(); setWholesaleSearch(''); }
          if (previousTab === 'wholesale-orders') {
            setWholesaleOrderForm({ shopId:'', productId:'prod-500ml', unit:'Pack', qty:1, freeQty:0, rate:products.find(p=>p.id==='prod-500ml')?.packPrice || products.find(p=>p.id==='prod-500ml')?.retail || 25, discount:0, paid:0, status:'Pending', paymentMethod:'Spot Cash' });
            setWholesaleOrderSearch(''); setWholesaleOrderStatusFilter('All');
            setWholesaleCart([]); setWholesaleDiscountMode('Rs');
          }
          if (previousTab === 'distribution') {
            setDistributorSearch(''); setDistributorOrderSearch(''); setDistributorCart([]);
            setDistributorPayDistributorId(''); setDistributorPayInvoiceId(''); setDistributorPayAmount(''); setDistributorPayNotes('');
          }
          setShowManualSugg(false); setManualSuggestions([]); setDispatchRouteSuggestions([]); setActiveReceiptPreview(null); setPrintData(null);
          window.scrollTo({ top: 0, behavior: 'auto' });
        }
        previousTabRef.current = activeTab;
      }, [activeTab]);

      useEffect(() => {
        if (previousSalesModeRef.current !== salesDeskMode) {
          resetCounterSaleDraft();
          setManualPhone(''); setManualName(''); setManualAddress(''); setManualRouteArea('General Route'); setManualStartingEmpties(0); setManualRiderId('');
          setOrderCustId(''); setOrderProdId('prod-19l'); setOrderQty(1); setOrderFreeQty(0); setOrderTime(''); setOrderPriority('Normal');
          setShowManualSugg(false); setManualSuggestions([]); setDispatchRouteSuggestions([]);
          window.scrollTo({ top: 0, behavior: 'auto' });
        }
        previousSalesModeRef.current = salesDeskMode;
      }, [salesDeskMode]);

      useEffect(() => {
        zahiStorage.setItem('neer_invoice_counter', invoiceCounter.toString());
      }, [invoiceCounter]);
      useEffect(() => {
        zahiStorage.setItem('neer_deposit_slip_counter', depositSlipCounter.toString());
      }, [depositSlipCounter]);

      useEffect(() => {
        zahiStorage.setItem('neer_checkin_date', checkinDate);
        setWholesaleOrderDate(checkinDate);
        setWholesalePaymentDate(checkinDate);
        setDistributorOrderDate(checkinDate);
        setPurchaseReportDate(checkinDate);
        setRiderReportDate(checkinDate);
        setReportStart(checkinDate);
        setReportEnd(checkinDate);
        setAppliedReportStart(checkinDate);
        setAppliedReportEnd(checkinDate);
        setAdminRecordDate(checkinDate);
      }, [checkinDate]);
      useEffect(() => {
        if (activeTab === 'staff-cash-handovers' && riderReportDate !== checkinDate) {
          setRiderReportDate(checkinDate);
          setRiderCashInputs({});
        }
      }, [activeTab, checkinDate]);

      useEffect(() => {
        zahiStorage.setItem('neer_customers', JSON.stringify(customers));
      }, [customers]);

      useEffect(() => {
        zahiStorage.setItem('neer_orders', JSON.stringify(orders));
      }, [orders]);

      useEffect(() => {
        zahiStorage.setItem('neer_payments', JSON.stringify(payments));
      }, [payments]);

      useEffect(() => {
        zahiStorage.setItem('neer_expenses', JSON.stringify(expenses));
      }, [expenses]);

      useEffect(() => {
        zahiStorage.setItem('neer_fixed_expenses', JSON.stringify(fixedExpenses));
      }, [fixedExpenses]);

      useEffect(() => {
        zahiStorage.setItem('neer_products', JSON.stringify(products));
      }, [products]);

      useEffect(() => { zahiStorage.setItem('neer_inventory_opening', JSON.stringify(inventoryOpening)); }, [inventoryOpening]);
      useEffect(() => { zahiStorage.setItem('neer_inventory_movements', JSON.stringify(inventoryMovements)); }, [inventoryMovements]);
      useEffect(() => { zahiStorage.setItem('neer_wholesale_customers', JSON.stringify(wholesaleCustomers)); }, [wholesaleCustomers]);
      useEffect(() => { zahiStorage.setItem('neer_wholesale_orders', JSON.stringify(wholesaleOrders)); }, [wholesaleOrders]);
      useEffect(() => { zahiStorage.setItem('mu_distributors', JSON.stringify(distributors)); }, [distributors]);
      useEffect(() => { zahiStorage.setItem('mu_distributor_orders', JSON.stringify(distributorOrders)); }, [distributorOrders]);
      useEffect(() => { zahiStorage.setItem('mu_distributor_payments', JSON.stringify(distributorPayments)); }, [distributorPayments]);
      useEffect(() => { zahiStorage.setItem('mu_distributor_prices', JSON.stringify(distributorPrices)); }, [distributorPrices]);
      useEffect(() => { zahiStorage.setItem('neer_store_items', JSON.stringify(storeItems)); }, [storeItems]);
      useEffect(() => { zahiStorage.setItem('neer_store_movements', JSON.stringify(storeMovements)); }, [storeMovements]);
      useEffect(() => { zahiStorage.setItem('neer_suppliers', JSON.stringify(suppliers)); }, [suppliers]);
      useEffect(() => { zahiStorage.setItem('neer_purchases', JSON.stringify(purchases)); }, [purchases]);
      useEffect(() => { zahiStorage.setItem('neer_supplier_payments', JSON.stringify(supplierPayments)); }, [supplierPayments]);
      useEffect(() => { zahiStorage.setItem('neer_activity_logs', JSON.stringify(activityLogs.slice(-5000))); }, [activityLogs]);
      useEffect(() => { zahiStorage.setItem('neer_compact_tables', compactTables ? 'true' : 'false'); }, [compactTables]);
      useEffect(() => { zahiStorage.setItem('neer_company_settings', JSON.stringify({ ...DEFAULT_COMPANY_SETTINGS, ...(companySettings || {}) })); }, [companySettings]);
      useEffect(() => { zahiStorage.setItem('neer_print_settings', JSON.stringify({ ...DEFAULT_PRINT_SETTINGS, ...(printSettings || {}) })); }, [printSettings]);
      useEffect(() => { zahiStorage.setItem('neer_category_settings', JSON.stringify({ ...DEFAULT_CATEGORY_SETTINGS, ...(categorySettings || {}) })); }, [categorySettings]);
      useEffect(() => { zahiStorage.setItem('neer_devices', JSON.stringify(devices)); }, [devices]);
      useEffect(() => { zahiStorage.setItem('neer_recycle_bin', JSON.stringify(recycleBin)); }, [recycleBin]);
      useEffect(() => { zahiStorage.setItem('neer_notifications', JSON.stringify(notifications.slice(-300))); }, [notifications]);
      useEffect(() => { zahiStorage.setItem('neer_empty_jar_movements', JSON.stringify(emptyJarMovements.slice(-10000))); }, [emptyJarMovements]);

      useEffect(() => {
        const safeStaff = normalizeStaffWithAdminFallback(staff);
        if (JSON.stringify(safeStaff) !== JSON.stringify(staff)) setStaff(safeStaff);
        zahiStorage.setItem('neer_staff', JSON.stringify(safeStaff));
      }, [staff]);

      useEffect(() => {
        zahiStorage.removeItem('neer_logged_user');
        if (currentUser) sessionStorage.setItem('neer_logged_user', JSON.stringify(currentUser));
        else sessionStorage.removeItem('neer_logged_user');
      }, [currentUser]);

      useEffect(() => {
        zahiStorage.setItem('neer_archived_orders', JSON.stringify(archivedOrders));
      }, [archivedOrders]);

      useEffect(() => {
        zahiStorage.setItem('neer_handovers', JSON.stringify(handovers));
      }, [handovers]);

      useEffect(() => {
        zahiStorage.setItem('neer_riders', JSON.stringify(riders));
      }, [riders]);

      // Optional Firebase cloud sync. Offline JSON/zahiStorage remains the master data source.
      const getCloudDeviceId = () => {
        let id = zahiStorage.getItem('neer_fb_device_id');
        const needsUniqueUpgrade = /^DEV-\d{5}$/i.test(String(id || '')) && zahiStorage.getItem('neer_unique_device_id') !== 'true';
        if (!id || needsUniqueUpgrade) {
          if (id) zahiStorage.setItem('neer_previous_fb_device_id', id);
          const uniquePart = globalThis.crypto?.randomUUID
            ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()
            : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`.toUpperCase();
          id = `DEV-${uniquePart}`;
          zahiStorage.setItem('neer_fb_device_id', id);
          zahiStorage.setItem('neer_unique_device_id', 'true');
        }
        return id;
      };

      const rotateCloudDeviceId = () => {
        const previousId = zahiStorage.getItem('neer_fb_device_id') || '';
        const uniquePart = globalThis.crypto?.randomUUID
          ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()
          : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`.toUpperCase();
        const nextId = `DEV-${uniquePart}`;
        if (previousId) zahiStorage.setItem('neer_previous_fb_device_id', previousId);
        zahiStorage.setItem('neer_fb_device_id', nextId);
        zahiStorage.setItem('neer_unique_device_id', 'true');
        return nextId;
      };
      const getDataEpochId = () => zahiStorage.getItem(V015_DATA_EPOCH_KEY) || 'legacy';

      const currentDeviceId = getCloudDeviceId();
      const currentDevice = devices.find(device => device.id === currentDeviceId);
      const isMasterDevice = currentUser?.role === 'Admin' || currentDevice?.role === 'Master';
      const canManageDevices = currentUser?.role === 'Admin' || currentDevice?.role === 'Master';
      const DEVICE_TYPES = ['Office PC','Counter PC','Manager Mobile','Rider Mobile','Warehouse PC','Accounts PC','Other'];
      const DEVICE_ROLES = ['Master','Admin Device','Manager','Counter','Accounts','Rider','Warehouse','Worker'];
      const currentDeviceTombstone = (safeReadJSON('neer_permanent_tombstones', {}) || {})[`devices:${currentDeviceId}`];
      const currentDeviceBlockReason = currentDeviceTombstone
        ? 'This device was removed and must be registered again.'
        : currentDevice?.removed
          ? 'This device was removed and must be registered again.'
          : currentDevice?.disabled
            ? 'This device is disabled by Admin.'
            : currentDevice?.approvalStatus === 'Rejected'
              ? 'This device registration was rejected.'
              : '';
      const getDeviceOnlineStatus = (device) => {
        if (device?.disabled || device?.removed || device?.approvalStatus === 'Rejected') return 'Offline';
        if (device?.id === currentDeviceId) return navigator.onLine ? 'Online' : 'Offline';
        const stamp = getTimeValue(device?.lastSync || device?.updatedAt || device?.registeredAt);
        return stamp && (Date.now() - stamp) < (10 * 60 * 1000) ? 'Online' : 'Offline';
      };

      // Repair legacy registries that accidentally contain more than one Master.
      // The earliest registered Master is retained; every other Master is safely
      // demoted and queued for sync so all devices converge on the same result.
      useEffect(() => {
        setDevices(previous => {
          const list = Array.isArray(previous) ? previous : [];
          const masters = list.filter(device => device?.role === 'Master' && !device?.deleted && !device?.removed);
          if (masters.length <= 1) return previous;
          const registeredTime = device => {
            const parsed = Date.parse(device?.registeredAt || device?.createdAt || device?.approvedAt || '');
            return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
          };
          const keeper = [...masters].sort((left, right) => registeredTime(left) - registeredTime(right) || String(left.id).localeCompare(String(right.id)))[0];
          const stamp = new Date().toISOString();
          return list.map(device => device?.role === 'Master' && device.id !== keeper.id ? {
            ...device,
            role: 'Worker',
            requestedRole: device.requestedRole === 'Master' ? 'Worker' : device.requestedRole,
            updatedAt: stamp,
            deviceId: currentDeviceId,
            syncStatus: 'pending'
          } : device);
        });
      }, []);

      useEffect(() => {
        const id = getCloudDeviceId();
        setDevices(prev => {
          const list = Array.isArray(prev) ? prev : [];
          return list.map(device => device.id === id ? {
            ...device,
            currentUser: currentUser?.user || device.currentUser || 'Not logged in',
            version: APP_VERSION,
            appVersion: APP_VERSION
          } : device);
        });
      }, []);

      useEffect(() => {
        if (!cloudLastSync) return;
        setDevices(prev => (Array.isArray(prev) ? prev : []).map(device => device.id === currentDeviceId ? { ...device, lastSync: cloudLastSync, updatedAt: cloudLastSync, currentUser: currentUser?.user || 'Not logged in', lastLoginUser:currentUser?.user || device.lastLoginUser || 'Not logged in', version:APP_VERSION, appVersion:APP_VERSION } : device));
      }, [cloudLastSync, currentUser?.user]);

      useEffect(() => {
        const stamp = new Date().toISOString();
        setDevices(prev => (Array.isArray(prev) ? prev : []).map(device => device.id === currentDeviceId ? { ...device, currentUser: currentUser?.user || 'Not logged in', lastLoginUser:currentUser?.user || device.lastLoginUser || 'Not logged in', version:APP_VERSION, appVersion:APP_VERSION, lastLoginAt:currentUser ? stamp : device.lastLoginAt, updatedAt:stamp } : device));
      }, [currentUser?.user]);

      useEffect(() => {
        if (!currentDevice) return;
        const commandStamp = currentDevice.forceLogoutAt || currentDevice.sessionResetAt || currentDevice.disabledAt || currentDevice.removedAt || '';
        const commandKey = `neer_device_command_ack_${currentDeviceId}`;
        const lastAck = zahiStorage.getItem(commandKey) || '';
        const mustLogout = Boolean(currentDeviceBlockReason) || (commandStamp && getTimeValue(commandStamp) > getTimeValue(lastAck));
        if (!mustLogout) return;
        if (commandStamp) zahiStorage.setItem(commandKey, commandStamp);
        if (cloudRuntimeRef.current.listenerUnsubscribe) cloudRuntimeRef.current.listenerUnsubscribe();
        cloudRuntimeRef.current.listenerUnsubscribe = null;
        cloudRuntimeRef.current.db = null;
        cloudRuntimeRef.current.modules = null;
        cloudRuntimeRef.current.bootstrapDone = false;
        setIsCloudOnline(false);
        zahiStorage.setItem('neer_fb_online', 'false');
        setCloudStatus(currentDeviceBlockReason || 'Device session reset by Admin');
        if (currentUser) {
          zahiStorage.removeItem('neer_logged_user');
          setCurrentUser(null);
          setLoginError(currentDeviceBlockReason || 'This device session was reset by Admin. Please sign in again.');
        }
      }, [currentDevice?.updatedAt, currentDevice?.forceLogoutAt, currentDevice?.sessionResetAt, currentDevice?.disabledAt, currentDevice?.removedAt, currentDeviceBlockReason]);

      const getFirebaseConfig = () => ({
        apiKey: String(fbApiKey || '').trim(),
        authDomain: String(fbAuthDomain || '').trim(),
        projectId: String(fbProjectId || '').trim()
      });
      const getSavedFirebaseConfig = () => ({ ...ZAHI_FIREBASE_CONFIG });
      const getSavedFirebaseConfigLegacy = () => {
        const savedProjectId = String(zahiStorage.getItem('neer_fb_project_id') || fbProjectId || '').trim();
        return {
          apiKey: String(zahiStorage.getItem('neer_fb_api_key') || fbApiKey || '').trim(),
          authDomain: String(zahiStorage.getItem('neer_fb_auth_domain') || fbAuthDomain || '').trim(),
          projectId: savedProjectId
        };
      };

      const withFirebaseTimeout = (promise, timeoutMs, label) => {
        let timeoutId;
        const timeout = new Promise((_, reject) => {
          timeoutId = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)} seconds.`)), timeoutMs);
        });
        return Promise.race([promise, timeout]).finally(() => clearTimeout(timeoutId));
      };

      const detectFirebaseRuntime = () => {
        const ua = String(navigator?.userAgent || '');
        return {
          isElectronRenderer: ua.includes('Electron'),
          isAndroidWebView: ua.includes('wv') || ua.includes('Android'),
          isBrowser: typeof window !== 'undefined' && typeof document !== 'undefined',
          supportsEsModules: true
        };
      };

      const loadFirebaseModules = async () => {
        if (window.__neerFirebaseModules) return window.__neerFirebaseModules;
        if (window.__zahiFirebaseBundle) {
          const b = window.__zahiFirebaseBundle;
          window.__neerFirebaseModules = { appModule:b.appModule, firestoreModule:b.firestoreModule, runtime:detectFirebaseRuntime(), sdkVersion:b.sdkVersion };
          return window.__neerFirebaseModules;
        }
        const version = '9.23.0';
        const appUrl = `https://www.gstatic.com/firebasejs/${version}/firebase-app.js`;
        const firestoreUrl = `https://www.gstatic.com/firebasejs/${version}/firebase-firestore.js`;
        const runtime = detectFirebaseRuntime();
        if (!runtime.isBrowser) throw new Error('Firebase cloud sync requires a Browser/Electron renderer runtime.');

        try {
          const [appModule, firestoreModule] = await withFirebaseTimeout(Promise.all([
            import(appUrl),
            import(firestoreUrl)
          ]), 10000, 'Firebase SDK loading');
          window.__neerFirebaseModules = { appModule, firestoreModule, runtime, sdkVersion: version };
          return window.__neerFirebaseModules;
        } catch (firstError) {
          const firstDetail = `${firstError?.code ? `${firstError.code}: ` : ''}${firstError?.message || String(firstError)}`;
          return await withFirebaseTimeout(new Promise((resolve, reject) => {
            const eventName = 'neer-firebase-esm-loaded';
            const errorName = 'neer-firebase-esm-error';
            const cleanup = () => {
              window.removeEventListener(eventName, onLoaded);
              window.removeEventListener(errorName, onFailed);
            };
            const onLoaded = () => {
              cleanup();
              if (window.__neerFirebaseModules) resolve(window.__neerFirebaseModules);
              else reject(new Error('Firebase ES module loader completed but modules were not available.'));
            };
            const onFailed = (event) => {
              cleanup();
              reject(new Error(`Firebase ES module loader failed. First error: ${firstDetail}. Module error: ${event?.detail || 'Unknown module script error'}`));
            };
            window.addEventListener(eventName, onLoaded, { once: true });
            window.addEventListener(errorName, onFailed, { once: true });
            const script = document.createElement('script');
            script.type = 'module';
            script.textContent = `
              import * as appModule from "${appUrl}";
              import * as firestoreModule from "${firestoreUrl}";
              window.__neerFirebaseModules = { appModule, firestoreModule, runtime: ${JSON.stringify(runtime)}, sdkVersion: "${version}" };
              window.dispatchEvent(new CustomEvent("${eventName}"));
            `;
            script.onerror = (event) => {
              window.dispatchEvent(new CustomEvent(errorName, { detail: event?.message || 'Script load failed' }));
            };
            document.head.appendChild(script);
          }), 10000, 'Firebase fallback module loading');
        }
      };

      const saveFirebaseSettingsToStorage = () => {
        const config = getFirebaseConfig();
        zahiStorage.setItem('neer_fb_project_id', config.projectId);
        zahiStorage.setItem('neer_fb_api_key', config.apiKey);
        zahiStorage.setItem('neer_fb_auth_domain', config.authDomain);
      };
      const disconnectFirebaseRuntime = (statusText = 'Offline Mode Active') => {
        if (cloudRuntimeRef.current.syncTimer) clearTimeout(cloudRuntimeRef.current.syncTimer);
        if (cloudRuntimeRef.current.listenerUnsubscribe) {
          try { cloudRuntimeRef.current.listenerUnsubscribe(); } catch (error) { console.warn('[Zahi sync] listener cleanup warning', error); }
        }
        cloudRuntimeRef.current.listenerUnsubscribe = null;
        cloudRuntimeRef.current.db = null;
        cloudRuntimeRef.current.modules = null;
        cloudRuntimeRef.current.bootstrapDone = false;
        cloudRuntimeRef.current.isConnecting = false;
        cloudRuntimeRef.current.isSyncing = false;
        setCloudBusy(false);
        setCloudStatus(statusText);
        updateSyncDebug({ listenerActive:false, lastError:'' });
      };
      const clearOldFirebaseRuntimeCache = () => {
        window.__neerFirebaseModules = null;
        window.__muFirestorePersistenceAttempted = false;
        zahiStorage.removeItem('neer_fb_sync_debug');
        zahiStorage.removeItem('neer_fb_last_runtime_project');
        try {
          if (window.indexedDB?.databases) {
            window.indexedDB.databases().then(databases => (databases || [])
              .filter(db => String(db?.name || '').toLowerCase().includes('firebase'))
              .forEach(db => db?.name && window.indexedDB.deleteDatabase(db.name)));
          }
        } catch (error) {
          console.warn('[Zahi sync] Firebase cache cleanup warning', error);
        }
      };

      const getTimeValue = (value) => {
        if (!value) return 0;
        if (typeof value === 'number') return value;
        if (typeof value?.toMillis === 'function') return value.toMillis();
        const parsed = new Date(value).getTime();
        return Number.isFinite(parsed) ? parsed : 0;
      };

      const buildStableCloudId = (moduleName, record, index = 0) => {
        if (record?.id) return String(record.id);
        if (record?.invoice) return String(record.invoice);
        if (record?.key) return String(record.key);
        const hint = record?.phone || record?.mobile || record?.customerId || record?.shopId || record?.name || record?.businessName || index;
        return `${moduleName}-${String(hint).replace(/[^a-z0-9_-]+/gi, '-').slice(0, 36)}-${index}`;
      };

      const withCloudMeta = (record, moduleName, index = 0, stamp = new Date().toISOString()) => {
        if (!record || typeof record !== 'object') return record;
        const stableStamp = record.updatedAt || record.adminEditedAt || record.createdAt || record.createdAtSync || record.saleTime || record.time || record.date || stamp;
        const created = record.createdAt || record.createdAtSync || stableStamp;
        return {
          ...record,
          id: buildStableCloudId(moduleName, record, index),
          createdAt: created,
          updatedAt: stableStamp,
          deviceId: record.deviceId || getCloudDeviceId(),
          syncStatus: record.syncStatus || 'synced',
          deleted: Boolean(record.deleted)
        };
      };

      const normalizeCloudArray = (list, moduleName, stamp) => {
        return (Array.isArray(list) ? list : [])
          .filter(item => item && typeof item === 'object')
          .map((item, index) => withCloudMeta(item, moduleName, index, stamp));
      };

      const sectionRecordCount = (payload) => {
        const data = payload?.data;
        if (Array.isArray(data)) return data.length;
        if (data && typeof data === 'object') {
          return Object.values(data).reduce((sum, value) => sum + (Array.isArray(value) ? value.length : 1), 0);
        }
        return 1;
      };

      const setSectionStamp = (section, stamp) => {
        if (stamp) zahiStorage.setItem(`neer_fb_section_stamp_${section}`, stamp);
      };

      const shouldApplyRemoteSection = (section, remoteStamp, remoteDeviceId) => {
        if (!section || !remoteStamp) return true;
        if (remoteDeviceId && remoteDeviceId === getCloudDeviceId()) return false;
        const localStamp = zahiStorage.getItem(`neer_fb_section_stamp_${section}`);
        return getTimeValue(remoteStamp) > getTimeValue(localStamp);
      };

      const liveModulePath = (moduleName) => ['plants', ZAHI_PLANT_ID, 'modules', moduleName, 'records'];

      const getPendingSyncQueue = () => safeReadArray('neer_fb_pending_record_queue', []);
      const savePendingSyncQueue = (queue) => zahiStorage.setItem('neer_fb_pending_record_queue', JSON.stringify(queue || []));
      const getPermanentTombstones = () => safeReadJSON('neer_permanent_tombstones', {}) || {};
      const getPermanentTombstone = (moduleName, id) => getPermanentTombstones()[`${moduleName}:${id}`] || null;
      const savePermanentTombstone = (moduleName, id, stamp, reason = 'Admin final delete') => {
        if (!moduleName || !id) return null;
        const map = getPermanentTombstones();
        const key = `${moduleName}:${id}`;
        const existing = map[key];
        const deletedAt = getTimeValue(existing?.deletedAt) > getTimeValue(stamp) ? existing.deletedAt : stamp;
        map[key] = { moduleName, id:String(id), deletedAt, updatedAt:deletedAt, reason, permanent:true, deleted:true, deletedBy:currentUser?.user || 'System', deletedDeviceId:getCloudDeviceId() };
        zahiStorage.setItem('neer_permanent_tombstones', JSON.stringify(map));
        return map[key];
      };
      const storageKeyForModule = (moduleName) => ({
        customers:'neer_customers', emptyJars:'neer_customers',
        orders:'neer_orders', customerOrders:'neer_orders',
        archivedOrders:'neer_archived_orders',
        payments:'neer_payments', recovery:'neer_payments',
        products:'neer_products',
        wholesaleShops:'neer_wholesale_customers', wholesaleCustomers:'neer_wholesale_customers',
        wholesaleOrders:'neer_wholesale_orders',
        distributors:'mu_distributors',
        distributorOrders:'mu_distributor_orders',
        distributorPayments:'mu_distributor_payments',
        distributorPrices:'mu_distributor_prices',
        inventoryMovements:'neer_inventory_movements',
        expenses:'neer_expenses', fixedExpenses:'neer_fixed_expenses',
        handovers:'neer_handovers', cashSheet:'neer_handovers', riderReports:'neer_handovers',
        riders:'neer_riders', staff:'neer_staff',
        storeItems:'neer_store_items', storeMovements:'neer_store_movements',
        suppliers:'neer_suppliers', purchases:'neer_purchases', supplierPayments:'neer_supplier_payments',
        activityLogs:'neer_activity_logs', devices:'neer_devices', recycleBin:'neer_recycle_bin',
        notifications:'neer_notifications', emptyJarMovements:'neer_empty_jar_movements'
      }[moduleName] || '');
      const normalizeIncomingLiveRecord = (moduleName, record) => {
        const stamp = record?.updatedAt || record?.createdAt || new Date().toISOString();
        const next = { ...record };
        if (['orders','customerOrders','archivedOrders','payments','recovery','wholesaleOrders','distributorOrders','distributorPayments','inventoryMovements','expenses','fixedExpenses','handovers','cashSheet','riderReports','storeMovements','purchases','supplierPayments','activityLogs','notifications','emptyJarMovements'].includes(moduleName)) {
          next.date = normalizeBusinessDate(next.date, stamp);
        }
        if (!next.updatedAt) next.updatedAt = stamp;
        if (!next.createdAt) next.createdAt = next.updatedAt;
        return next;
      };
      const writeMergedArrayCache = (moduleName, nextList) => {
        const key = storageKeyForModule(moduleName);
        if (!key) return;
        const limit = moduleName === 'activityLogs' ? 5000 : moduleName === 'notifications' ? 300 : moduleName === 'emptyJarMovements' ? 10000 : null;
        const safeList = limit ? nextList.slice(-limit) : nextList;
        zahiStorage.setItem(key, JSON.stringify(safeList));
      };
      const forceAppDataChanged = (reason = 'sync-data-changed', detail = {}) => {
        const stamp = new Date().toISOString();
        zahiStorage.setItem('neer_last_ui_refresh_at', stamp);
        setDataRefreshTick(tick => tick + 1);
        setSyncDebugInfo(prev => {
          const next = { ...(prev || {}), lastUiRefreshTime:stamp, lastMergeTime:detail.lastMergeTime || stamp, pendingQueueCount:getPendingSyncQueue().length, localRecordsCount:getLocalRecordCount(), listenerActive:Boolean(cloudRuntimeRef.current.listenerUnsubscribe), ...detail };
          zahiStorage.setItem('neer_fb_sync_debug', JSON.stringify(next));
          return next;
        });
        window.dispatchEvent(new CustomEvent('APP_DATA_CHANGED', { detail:{ reason, stamp, ...detail } }));
      };
      const getLocalRecordCount = () => Object.values(getLiveSyncModules()).reduce((sum, records) => sum + (Array.isArray(records) ? records.filter(record => record && record.deleted !== true).length : 0), 0);
      const updateSyncDebug = (patch = {}) => {
        const next = {
          lastUploadModule:syncDebugInfo?.lastUploadModule || '-',
          lastDownloadModule:syncDebugInfo?.lastDownloadModule || '-',
          lastRecordId:syncDebugInfo?.lastRecordId || '-',
          lastError:syncDebugInfo?.lastError || '',
          pendingQueueCount:getPendingSyncQueue().length,
          localRecordsCount:getLocalRecordCount(),
          connectedDevicesCount:(Array.isArray(devices) ? devices : []).filter(device => device.deleted !== true && device.approvalStatus !== 'Rejected').length,
          listenerActive:Boolean(cloudRuntimeRef.current.listenerUnsubscribe),
          updatedAt:new Date().toISOString(),
          ...patch
        };
        zahiStorage.setItem('neer_fb_sync_debug', JSON.stringify(next));
        setSyncDebugInfo(next);
      };

      const buildLiveRecord = (moduleName, rawRecord, index = 0, op = 'upsert', stamp = null) => {
        const now = stamp || new Date().toISOString();
        const base = rawRecord && typeof rawRecord === 'object' ? rawRecord : {};
        const id = buildStableCloudId(moduleName, base, index);
        const createdAt = base.createdAt || base.createdAtSync || base.saleTime || base.time || base.date || now;
        return {
          ...base,
          id,
          dataEpochId: base.dataEpochId || getDataEpochId(),
          createdAt,
          updatedAt: op === 'delete' ? (base.updatedAt || now) : (base.updatedAt || now),
          deletedAt: op === 'delete' ? (base.deletedAt || base.updatedAt || now) : base.deletedAt,
          deletedBy: op === 'delete' ? (base.deletedBy || currentUser?.user || 'System') : base.deletedBy,
          deletedDeviceId: op === 'delete' ? (base.deletedDeviceId || base.deviceId || getCloudDeviceId()) : base.deletedDeviceId,
          deviceId: base.deviceId || getCloudDeviceId(),
          syncStatus: op === 'delete' ? 'deleted' : 'synced',
          deleted: op === 'delete' ? true : Boolean(base.deleted)
        };
      };

      const getLiveSyncModules = () => {
        const now = new Date().toISOString();
        const oldStableStamp = '1970-01-01T00:00:00.000Z';
        const inventoryOpeningRecords = Object.entries(inventoryOpening || {}).map(([key, value]) => ({ id: key, key, value: Number(value) || 0, updatedAt: zahiStorage.getItem(`neer_inventory_opening_stamp_${key}`) || oldStableStamp }));
        const settingsRecord = { id: 'settings-main', checkinDate:normalizeBusinessDate(checkinDate || getLocalISODate()), invoiceCounter, depositSlipCounter, appVersion: APP_VERSION, updatedAt: zahiStorage.getItem('neer_settings_sync_stamp') || oldStableStamp };
        const companySettingsRecord = { ...DEFAULT_COMPANY_SETTINGS, ...(companySettings || {}), id: 'company-settings-main', updatedAt: zahiStorage.getItem('neer_company_settings_stamp') || oldStableStamp };
        const printSettingsRecord = { ...DEFAULT_PRINT_SETTINGS, ...(printSettings || {}), id: 'print-settings-main', updatedAt: zahiStorage.getItem('neer_print_settings_stamp') || oldStableStamp };
        const categorySettingsRecord = { ...DEFAULT_CATEGORY_SETTINGS, ...(categorySettings || {}), id: 'category-settings-main', updatedAt: zahiStorage.getItem('neer_category_settings_stamp') || oldStableStamp };
        const emptyJarRecords = customers.map(c => ({ id: c.id, customerId: c.id, name: c.name, phone: c.phone, emptyGallons: Number(c.emptyGallons) || 0, updatedAt: c.updatedAt || c.adminEditedAt || c.createdAt || oldStableStamp }));
        const receiptRecords = [
          ...orders.map(o => ({ ...o, receiptType: 'retail-active' })),
          ...archivedOrders.map(o => ({ ...o, receiptType: 'retail-archived' })),
          ...wholesaleOrders.map(o => ({ ...o, receiptType: 'wholesale' })),
          ...distributorOrders.map(o => ({ ...o, receiptType: 'distribution' }))
        ];
        return {
          customers: normalizeCloudArray(customers, 'customers', now),
          orders: normalizeCloudArray(orders, 'orders', now),
          customerOrders: normalizeCloudArray(orders, 'customerOrders', now),
          archivedOrders: normalizeCloudArray(archivedOrders, 'archivedOrders', now),
          payments: normalizeCloudArray(payments, 'payments', now),
          inventoryOpening: normalizeCloudArray(inventoryOpeningRecords, 'inventoryOpening', now),
          inventoryMovements: normalizeCloudArray(inventoryMovements, 'inventoryMovements', now),
          products: normalizeCloudArray(products, 'products', now),
          wholesaleShops: normalizeCloudArray(wholesaleCustomers, 'wholesaleShops', now),
          wholesaleCustomers: normalizeCloudArray(wholesaleCustomers, 'wholesaleCustomers', now),
          wholesaleOrders: normalizeCloudArray(wholesaleOrders, 'wholesaleOrders', now),
          distributors: normalizeCloudArray(distributors, 'distributors', now),
          distributorOrders: normalizeCloudArray(distributorOrders, 'distributorOrders', now),
          distributorPayments: normalizeCloudArray(distributorPayments, 'distributorPayments', now),
          distributorPrices: normalizeCloudArray(Object.entries(distributorPrices || {}).map(([id, row]) => ({ id, productId:id, ...(row || {}) })), 'distributorPrices', now),
          expenses: normalizeCloudArray(expenses, 'expenses', now),
          fixedExpenses: normalizeCloudArray(fixedExpenses, 'fixedExpenses', now),
          handovers: normalizeCloudArray(handovers, 'handovers', now),
          cashSheet: normalizeCloudArray(handovers, 'cashSheet', now),
          riderReports: normalizeCloudArray(handovers.filter(row => row.kind === 'rider'), 'riderReports', now),
          riders: normalizeCloudArray(riders, 'riders', now),
          staff: normalizeCloudArray(staff, 'staff', now),
          storeItems: normalizeCloudArray(storeItems, 'storeItems', now),
          storeMovements: normalizeCloudArray(storeMovements, 'storeMovements', now),
          suppliers: normalizeCloudArray(suppliers, 'suppliers', now),
          purchases: normalizeCloudArray(purchases, 'purchases', now),
          supplierPayments: normalizeCloudArray(supplierPayments, 'supplierPayments', now),
          activityLogs: normalizeCloudArray(activityLogs, 'activityLogs', now),
          devices: normalizeCloudArray(devices, 'devices', now),
          recycleBin: normalizeCloudArray(recycleBin, 'recycleBin', now),
          notifications: normalizeCloudArray(notifications, 'notifications', now),
          settings: normalizeCloudArray([settingsRecord], 'settings', now),
          companySettings: normalizeCloudArray([companySettingsRecord], 'companySettings', now),
          printSettings: normalizeCloudArray([printSettingsRecord], 'printSettings', now),
          categorySettings: normalizeCloudArray([categorySettingsRecord], 'categorySettings', now),
          emptyJars: normalizeCloudArray(emptyJarRecords, 'emptyJars', now),
          emptyJarMovements: normalizeCloudArray(emptyJarMovements, 'emptyJarMovements', now),
          recovery: normalizeCloudArray(payments, 'recovery', now),
          receipts: normalizeCloudArray(receiptRecords, 'receipts', now)
        };
      };

      const mapRecordsById = (records, moduleName) => {
        const map = {};
        (Array.isArray(records) ? records : []).forEach((record, index) => {
          const normalized = buildLiveRecord(moduleName, record, index, record?.deleted ? 'delete' : 'upsert', record?.updatedAt || new Date().toISOString());
          map[normalized.id] = normalized;
        });
        return map;
      };

      const getCurrentLiveRecord = (moduleName, id) => liveSyncRef.current.moduleMaps?.[moduleName]?.[id] || null;

      const queueLiveRecord = (moduleName, record, op = 'upsert') => {
        const normalized = buildLiveRecord(moduleName, record, 0, op);
        const queue = getPendingSyncQueue().filter(item => !(item.moduleName === moduleName && item.id === normalized.id));
        queue.push({ moduleName, id: normalized.id, op, record: normalized, queuedAt: new Date().toISOString() });
        savePendingSyncQueue(queue);
        zahiStorage.setItem('neer_fb_pending_sync', 'true');
        console.info('[NEER sync queue]', { moduleName, id: normalized.id, op, deviceId: normalized.deviceId, updatedAt: normalized.updatedAt });
      };

      const queuePermanentDelete = (moduleName, record, reason = 'Admin final delete') => {
        if (!moduleName || !record) return null;
        const id = buildStableCloudId(moduleName, record);
        const stamp = new Date().toISOString();
        savePermanentTombstone(moduleName, id, stamp, reason);
        const tombstone = {
          ...record,
          id,
          updatedAt:stamp,
          deletedAt:stamp,
          deletedBy:currentUser?.user || 'Admin',
          deletedDeviceId:getCloudDeviceId(),
          deviceId:getCloudDeviceId(),
          syncStatus:'deleted',
          deleted:true,
          permanentDelete:true,
          deleteReason:reason
        };
        queueLiveRecord(moduleName, tombstone, 'delete');
        return tombstone;
      };

      const applyLiveRecordToLocal = (moduleName, remoteRecord) => {
        if (!remoteRecord?.id) return 0;
        const remoteTime = getTimeValue(remoteRecord.updatedAt);
        const currentEpochId = getDataEpochId();
        if (zahiStorage.getItem(V015_OFFLINE_FRESH_MARKER) === 'true' && !remoteRecord.deleted && remoteRecord.dataEpochId !== currentEpochId) {
          console.info('[Zahi V01.5 Offline Fresh] Ignored cloud record from old/missing data epoch.', { moduleName, recordId:remoteRecord.id, remoteEpoch:remoteRecord.dataEpochId, currentEpochId });
          return 0;
        }
        const freshStartCutoff = getTimeValue(zahiStorage.getItem(LEGACY_FRESH_START_AT_KEY) || LEGACY_FRESH_START_CUTOFF);
        if (!remoteRecord.deleted && (isLegacyTransactionRecord(moduleName, remoteRecord) || (LEGACY_TRANSACTION_CLOUD_MODULES.includes(moduleName) && remoteTime < freshStartCutoff))) {
          console.info('[Zahi sync] Ignored pre-cleanup cloud record.', { moduleName, recordId:remoteRecord.id, remoteUpdatedAt:remoteRecord.updatedAt, freshStartCutoff:LEGACY_FRESH_START_CUTOFF });
          return 0;
        }
        const productionResetAt = getTimeValue(zahiStorage.getItem(V013_FRESH_START_AT_KEY));
        if (!remoteRecord.deleted && productionResetAt && V013_BUSINESS_CLOUD_MODULES.includes(moduleName) && remoteTime < productionResetAt) {
          const localResetRecord = getCurrentLiveRecord(moduleName, remoteRecord.id);
          if (localResetRecord && getTimeValue(localResetRecord.updatedAt) >= productionResetAt) {
            queueLiveRecord(moduleName, localResetRecord, localResetRecord.deleted ? 'delete' : 'upsert');
          } else {
            savePermanentTombstone(moduleName, remoteRecord.id, zahiStorage.getItem(V013_FRESH_START_AT_KEY), 'V01.3 production fresh start');
            queueLiveRecord(moduleName, { id:remoteRecord.id, updatedAt:zahiStorage.getItem(V013_FRESH_START_AT_KEY), deletedAt:zahiStorage.getItem(V013_FRESH_START_AT_KEY), permanentDelete:true, deleteReason:'V01.3 production fresh start' }, 'delete');
          }
          console.info('[Zahi V01.3 sync] Rejected pre-reset cloud record.', { moduleName, recordId:remoteRecord.id, remoteUpdatedAt:remoteRecord.updatedAt });
          return 0;
        }
        const permanentMarker = getPermanentTombstone(moduleName, remoteRecord.id);
        if (remoteRecord.deleted) {
          savePermanentTombstone(moduleName, remoteRecord.id, remoteRecord.deletedAt || remoteRecord.updatedAt || new Date().toISOString(), remoteRecord.deleteReason || 'Remote synced delete');
        } else if (!remoteRecord.deleted && permanentMarker && getTimeValue(remoteRecord.updatedAt) <= getTimeValue(permanentMarker.deletedAt)) {
          console.info('[NEER sync permanent delete] Rejected attempted restore.', { moduleName, recordId:remoteRecord.id, remoteUpdatedAt:remoteRecord.updatedAt, deletedAt:permanentMarker.deletedAt });
          queueLiveRecord(moduleName, { id:remoteRecord.id, updatedAt:permanentMarker.deletedAt, deletedAt:permanentMarker.deletedAt, deletedBy:permanentMarker.deletedBy || 'System', deletedDeviceId:permanentMarker.deletedDeviceId || getCloudDeviceId(), permanentDelete:true, deleteReason:permanentMarker.reason }, 'delete');
          return 0;
        }
        const localRecord = getCurrentLiveRecord(moduleName, remoteRecord.id);
        const localTime = getTimeValue(localRecord?.updatedAt);
        const conflictResult = !localRecord ? 'download-new' : remoteTime > localTime ? 'download-newer' : 'keep-local-newer';
        console.info('[NEER sync compare]', { moduleName, recordId: remoteRecord.id, remoteDeviceId: remoteRecord.deviceId, localUpdatedAt: localRecord?.updatedAt, remoteUpdatedAt: remoteRecord.updatedAt, conflictResult });
        if (localRecord && localTime >= remoteTime) {
          if (localTime > remoteTime && isCloudOnline) {
            queueLiveRecord(moduleName, localRecord, localRecord.deleted ? 'delete' : 'upsert');
            setTimeout(() => flushPendingSyncQueue('local-newer-conflict-reupload').catch(error => console.error('[NEER sync] conflict reupload failed', error)), 250);
          }
          return 0;
        }

        const runtime = cloudRuntimeRef.current;
        runtime.remoteApplying = true;
        const upsertArray = (setter, deletedRemoves = true) => {
          const incomingRecord = normalizeIncomingLiveRecord(moduleName, remoteRecord);
          setter(prev => {
            const list = Array.isArray(prev) ? prev : [];
            const without = list.filter(item => buildStableCloudId(moduleName, item) !== incomingRecord.id);
            const next = incomingRecord.deleted && deletedRemoves ? without : [...without, incomingRecord];
            writeMergedArrayCache(moduleName, next);
            return next;
          });
        };

        try {
          if (moduleName === 'customers') upsertArray(setCustomers);
          else if (moduleName === 'customerOrders' || moduleName === 'orders') upsertArray(setOrders);
          else if (moduleName === 'archivedOrders') upsertArray(setArchivedOrders);
          else if (moduleName === 'payments' || moduleName === 'recovery') upsertArray(setPayments);
          else if (moduleName === 'products') upsertArray(setProducts);
          else if (moduleName === 'wholesaleShops' || moduleName === 'wholesaleCustomers') upsertArray(setWholesaleCustomers);
          else if (moduleName === 'wholesaleOrders') upsertArray(setWholesaleOrders);
          else if (moduleName === 'distributors') upsertArray(setDistributors);
          else if (moduleName === 'distributorOrders') upsertArray(setDistributorOrders);
          else if (moduleName === 'distributorPayments') upsertArray(setDistributorPayments);
          else if (moduleName === 'distributorPrices') {
            setDistributorPrices(prev => {
              const next = { ...(prev || {}) };
              const key = remoteRecord.productId || remoteRecord.id;
              if (remoteRecord.deleted) delete next[key];
              else next[key] = { ...(next[key] || {}), ...remoteRecord, productId:key };
              zahiStorage.setItem('mu_distributor_prices', JSON.stringify(next));
              return next;
            });
          }
          else if (moduleName === 'inventoryMovements') upsertArray(setInventoryMovements);
          else if (moduleName === 'expenses') upsertArray(setExpenses);
          else if (moduleName === 'fixedExpenses') upsertArray(setFixedExpenses);
          else if (moduleName === 'handovers' || moduleName === 'cashSheet' || moduleName === 'riderReports') upsertArray(setHandovers);
          else if (moduleName === 'riders') upsertArray(setRiders);
          else if (moduleName === 'staff') upsertArray(setStaff);
          else if (moduleName === 'storeItems') upsertArray(setStoreItems);
          else if (moduleName === 'storeMovements') upsertArray(setStoreMovements);
          else if (moduleName === 'suppliers') upsertArray(setSuppliers);
          else if (moduleName === 'purchases') upsertArray(setPurchases);
          else if (moduleName === 'supplierPayments') upsertArray(setSupplierPayments);
          else if (moduleName === 'activityLogs') upsertArray(setActivityLogs);
          else if (moduleName === 'devices') upsertArray(setDevices);
          else if (moduleName === 'recycleBin') upsertArray(setRecycleBin, false);
          else if (moduleName === 'notifications') upsertArray(setNotifications, false);
          else if (moduleName === 'inventoryOpening') {
            setInventoryOpening(prev => {
              const next = { ...(prev || {}) };
              const key = remoteRecord.key || remoteRecord.id;
              if (remoteRecord.deleted) delete next[key];
              else next[key] = Number(remoteRecord.value) || 0;
              zahiStorage.setItem(`neer_inventory_opening_stamp_${key}`, remoteRecord.updatedAt || new Date().toISOString());
              zahiStorage.setItem('neer_inventory_opening', JSON.stringify(next));
              return next;
            });
          } else if (moduleName === 'settings') {
            if (!remoteRecord.deleted) {
              if (remoteRecord.checkinDate) {
                const incomingDate = normalizeBusinessDate(remoteRecord.checkinDate, remoteRecord.updatedAt);
                setCheckinDate(incomingDate);
              }
              if (Number(remoteRecord.invoiceCounter)) setInvoiceCounter(Number(remoteRecord.invoiceCounter));
              if (Number(remoteRecord.depositSlipCounter)) setDepositSlipCounter(Number(remoteRecord.depositSlipCounter));
              zahiStorage.setItem('neer_settings_sync_stamp', remoteRecord.updatedAt || new Date().toISOString());
            }
          } else if (moduleName === 'companySettings' && !remoteRecord.deleted) {
            setCompanySettings({ ...DEFAULT_COMPANY_SETTINGS, ...remoteRecord });
            zahiStorage.setItem('neer_company_settings_stamp', remoteRecord.updatedAt || new Date().toISOString());
          } else if (moduleName === 'printSettings' && !remoteRecord.deleted) {
            setPrintSettings({ ...DEFAULT_PRINT_SETTINGS, ...remoteRecord });
            zahiStorage.setItem('neer_print_settings_stamp', remoteRecord.updatedAt || new Date().toISOString());
          } else if (moduleName === 'categorySettings' && !remoteRecord.deleted) {
            setCategorySettings({ ...DEFAULT_CATEGORY_SETTINGS, ...remoteRecord });
            zahiStorage.setItem('neer_category_settings_stamp', remoteRecord.updatedAt || new Date().toISOString());
          } else if (moduleName === 'emptyJars') {
            setCustomers(prev => {
              const next = prev.map(c => c.id === (remoteRecord.customerId || remoteRecord.id) ? { ...c, emptyGallons: Number(remoteRecord.emptyGallons) || 0, updatedAt: remoteRecord.updatedAt } : c);
              zahiStorage.setItem('neer_customers', JSON.stringify(next));
              return next;
            });
          } else if (moduleName === 'emptyJarMovements') {
            upsertArray(setEmptyJarMovements);
          }
          forceAppDataChanged('firebase-record-merged', { lastDownloadModule:moduleName, lastRecordId:remoteRecord.id, lastError:'', lastMergeTime:new Date().toISOString(), listenerActive:Boolean(cloudRuntimeRef.current.listenerUnsubscribe) });
          setCloudStatus('Cloud Mode ON');
          zahiStorage.setItem('neer_fb_last_sync', remoteRecord.updatedAt || new Date().toISOString());
          setCloudLastSync(remoteRecord.updatedAt || new Date().toISOString());
          return 1;
        } finally {
          setTimeout(() => { cloudRuntimeRef.current.remoteApplying = false; }, 600);
        }
      };

      const buildCloudSyncSections = () => {
        const now = new Date().toISOString();
        const activeOrders = normalizeCloudArray(orders, 'customerOrders', now);
        const oldOrders = normalizeCloudArray(archivedOrders, 'archivedOrders', now);
        const safeWholesaleItems = normalizeCloudArray(wholesaleOrders, 'wholesaleOrders', now).map(order => ({
          ...order,
          normalizedItems: Array.isArray(order.items) ? order.items : []
        }));
        const safeDistributorItems = normalizeCloudArray(distributorOrders, 'distributorOrders', now).map(order => ({
          ...order,
          normalizedItems: Array.isArray(order.items) ? order.items : []
        }));
        const safeDistributorPrices = Object.entries(distributorPrices || {}).map(([id, row]) => ({ id, productId:id, ...(row || {}) }));
        return {
          customers: { data: normalizeCloudArray(customers, 'customers', now), module: 'Customers' },
          customerOrders: { data: activeOrders, module: 'Customer orders / Dispatch / Counter POS / Daily route sheet' },
          archivedOrders: { data: oldOrders, module: 'Archived receipts / invoices' },
          wholesaleShops: { data: normalizeCloudArray(wholesaleCustomers, 'wholesaleShops', now), module: 'Wholesale shops' },
          wholesaleOrders: { data: safeWholesaleItems, module: 'Wholesale orders' },
          distributors: { data: normalizeCloudArray(distributors, 'distributors', now), module: 'Distributors' },
          distributorOrders: { data: safeDistributorItems, module: 'Distributor orders' },
          distributorPayments: { data: normalizeCloudArray(distributorPayments, 'distributorPayments', now), module: 'Distributor recovery / ledger payments' },
          distributorPrices: { data: normalizeCloudArray(safeDistributorPrices, 'distributorPrices', now), module: 'Distributor price structure' },
          inventoryOpening: { data: { ...inventoryOpening }, module: 'Inventory opening stock' },
          inventoryMovements: { data: normalizeCloudArray(inventoryMovements, 'inventoryMovements', now), module: 'Stock in / stock out' },
          payments: { data: normalizeCloudArray(payments, 'payments', now), module: 'Payments / Ledger / Recovery' },
          expenses: { data: normalizeCloudArray(expenses, 'expenses', now), module: 'Expenses' },
          fixedExpenses: { data: normalizeCloudArray(fixedExpenses, 'fixedExpenses', now), module: 'Fixed expenses' },
          products: { data: normalizeCloudArray(products, 'products', now), module: 'Product catalog' },
          riders: { data: normalizeCloudArray(riders, 'riders', now), module: 'Riders' },
          handovers: { data: normalizeCloudArray(handovers, 'handovers', now), module: 'Cash sheet / handovers' },
          storeItems: { data: normalizeCloudArray(storeItems, 'storeItems', now), module: 'Store / raw material items' },
          storeMovements: { data: normalizeCloudArray(storeMovements, 'storeMovements', now), module: 'Store stock movements' },
          suppliers: { data: normalizeCloudArray(suppliers, 'suppliers', now), module: 'Suppliers' },
          purchases: { data: normalizeCloudArray(purchases, 'purchases', now), module: 'Purchases' },
          supplierPayments: { data: normalizeCloudArray(supplierPayments, 'supplierPayments', now), module: 'Supplier ledger payments' },
          activityLogs: { data: normalizeCloudArray(activityLogs, 'activityLogs', now), module: 'Activity / audit log' },
          devices: { data: normalizeCloudArray(devices, 'devices', now), module: 'Device management' },
          recycleBin: { data: normalizeCloudArray(recycleBin, 'recycleBin', now), module: 'Recycle bin / soft deletes' },
          notifications: { data: normalizeCloudArray(notifications, 'notifications', now), module: 'Notification center' },
          settings: { data: { checkinDate, invoiceCounter, depositSlipCounter, staff: normalizeCloudArray(staff, 'staff', now), companySettings:{...DEFAULT_COMPANY_SETTINGS, ...(companySettings || {})}, printSettings:{...DEFAULT_PRINT_SETTINGS, ...(printSettings || {})}, categorySettings:{...DEFAULT_CATEGORY_SETTINGS, ...(categorySettings || {})}, appVersion: APP_VERSION }, module: 'Settings' },
          companySettings: { data: { ...DEFAULT_COMPANY_SETTINGS, ...(companySettings || {}) }, module: 'Company settings' },
          printSettings: { data: { ...DEFAULT_PRINT_SETTINGS, ...(printSettings || {}) }, module: 'Print settings' },
          categorySettings: { data: { ...DEFAULT_CATEGORY_SETTINGS, ...(categorySettings || {}) }, module: 'Dynamic categories / routes' },
          emptyJars: { data: normalizeCloudArray(customers.map(c => ({ id: c.id, customerId: c.id, name: c.name, phone: c.phone, emptyGallons: Number(c.emptyGallons) || 0 })), 'emptyJars', now), module: 'Empty jars' },
          emptyJarMovements: { data: normalizeCloudArray(emptyJarMovements, 'emptyJarMovements', now), module: 'Empty jar movement history' },
          receipts: { data: { retail: [...activeOrders, ...oldOrders], wholesale: safeWholesaleItems, distribution: safeDistributorItems }, module: 'Receipts / invoices' }
        };
      };

      const dedupeCloudRecords = (list, moduleName, stamp = new Date().toISOString()) => {
        const map = new Map();
        (Array.isArray(list) ? list : []).filter(item => item && typeof item === 'object').forEach((item, index) => {
          const id = buildStableCloudId(moduleName, item, index);
          const candidate = {
            ...item,
            id,
            createdAt: item.createdAt || item.createdAtSync || stamp,
            updatedAt: item.updatedAt || stamp,
            deviceId: item.deviceId || ''
          };
          const existing = map.get(id);
          if (!existing || getTimeValue(candidate.updatedAt) >= getTimeValue(existing.updatedAt)) map.set(id, candidate);
        });
        return Array.from(map.values());
      };

      const applyRemoteCloudSection = (section, payload, options = {}) => {
        const remoteStamp = payload?.updatedAt || options.updatedAt || new Date().toISOString();
        const remoteDeviceId = payload?.deviceId || options.deviceId || '';
        if (!options.force && !shouldApplyRemoteSection(section, remoteStamp, remoteDeviceId)) {
          console.info('[NEER sync] skipped remote section', { section, remoteStamp, remoteDeviceId });
          return 0;
        }

        const data = payload?.data;
        const runtime = cloudRuntimeRef.current;
        runtime.remoteApplying = true;
        console.info('[NEER sync] applying remote section', { section, remoteStamp, remoteDeviceId });
        let applied = 0;

        const applyArray = (setter, moduleName) => {
          const next = dedupeCloudRecords(data, moduleName, remoteStamp);
          setter(next);
          applied = next.length;
        };

        try {
          if (section === 'customers') applyArray(setCustomers, 'customers');
          else if (section === 'customerOrders') applyArray(setOrders, 'customerOrders');
          else if (section === 'archivedOrders') applyArray(setArchivedOrders, 'archivedOrders');
          else if (section === 'wholesaleShops') applyArray(setWholesaleCustomers, 'wholesaleShops');
          else if (section === 'wholesaleOrders') applyArray(setWholesaleOrders, 'wholesaleOrders');
          else if (section === 'distributors') applyArray(setDistributors, 'distributors');
          else if (section === 'distributorOrders') applyArray(setDistributorOrders, 'distributorOrders');
          else if (section === 'distributorPayments') applyArray(setDistributorPayments, 'distributorPayments');
          else if (section === 'distributorPrices') {
            const list = dedupeCloudRecords(data, 'distributorPrices', remoteStamp);
            const next = {};
            list.forEach(row => { const key = row.productId || row.id; if (key && !row.deleted) next[key] = row; });
            setDistributorPrices(next);
            applied = Object.keys(next).length;
          }
          else if (section === 'inventoryOpening') {
            setInventoryOpening(data && typeof data === 'object' && !Array.isArray(data) ? data : {});
            applied = Object.keys(data || {}).length;
          } else if (section === 'inventoryMovements') applyArray(setInventoryMovements, 'inventoryMovements');
          else if (section === 'payments') applyArray(setPayments, 'payments');
          else if (section === 'expenses') applyArray(setExpenses, 'expenses');
          else if (section === 'fixedExpenses') applyArray(setFixedExpenses, 'fixedExpenses');
          else if (section === 'products') applyArray(setProducts, 'products');
          else if (section === 'riders') applyArray(setRiders, 'riders');
          else if (section === 'handovers') applyArray(setHandovers, 'handovers');
          else if (section === 'devices') applyArray(setDevices, 'devices');
          else if (section === 'recycleBin') applyArray(setRecycleBin, 'recycleBin');
          else if (section === 'notifications') applyArray(setNotifications, 'notifications');
          else if (section === 'settings' && data && typeof data === 'object') {
            if (data.checkinDate) setCheckinDate(data.checkinDate);
            if (Number(data.invoiceCounter)) setInvoiceCounter(Number(data.invoiceCounter));
            if (Number(data.depositSlipCounter)) setDepositSlipCounter(Number(data.depositSlipCounter));
            if (Array.isArray(data.staff)) setStaff(dedupeCloudRecords(data.staff, 'staff', remoteStamp));
            if (data.companySettings) setCompanySettings({ ...DEFAULT_COMPANY_SETTINGS, ...data.companySettings });
            if (data.printSettings) setPrintSettings({ ...DEFAULT_PRINT_SETTINGS, ...data.printSettings });
            if (data.categorySettings) setCategorySettings({ ...DEFAULT_CATEGORY_SETTINGS, ...data.categorySettings });
            applied = 1 + (Array.isArray(data.staff) ? data.staff.length : 0);
          } else if (section === 'companySettings' && data && typeof data === 'object') {
            setCompanySettings({ ...DEFAULT_COMPANY_SETTINGS, ...data });
            applied = 1;
          } else if (section === 'printSettings' && data && typeof data === 'object') {
            setPrintSettings({ ...DEFAULT_PRINT_SETTINGS, ...data });
            applied = 1;
          } else if (section === 'categorySettings' && data && typeof data === 'object') {
            setCategorySettings({ ...DEFAULT_CATEGORY_SETTINGS, ...data });
            applied = 1;
          } else if (section === 'emptyJars' && Array.isArray(data)) {
            const jarMap = new Map(data.map(item => [item.customerId || item.id, Number(item.emptyGallons) || 0]));
            setCustomers(prev => prev.map(c => jarMap.has(c.id) ? { ...c, emptyGallons: jarMap.get(c.id), updatedAt: remoteStamp } : c));
            applied = jarMap.size;
          } else if (section === 'emptyJarMovements' && Array.isArray(data)) {
            setEmptyJarMovements(dedupeCloudRecords(data, 'emptyJarMovements', remoteStamp));
            applied = data.length;
          } else if (section === 'receipts') {
            applied = sectionRecordCount(payload);
          }

          setSectionStamp(section, remoteStamp);
          zahiStorage.setItem('neer_fb_last_sync', remoteStamp);
          setCloudLastSync(remoteStamp);
          setCloudStatus('Cloud Mode ON');
          return applied;
        } finally {
          setTimeout(() => { cloudRuntimeRef.current.remoteApplying = false; }, 700);
        }
      };

      const uploadLiveRecordToFirestore = async (moduleName, record, op = 'upsert', reason = 'auto') => {
        const runtime = cloudRuntimeRef.current;
        const { doc, getDoc, setDoc } = runtime.modules || {};
        if (!runtime.db || !doc || !getDoc || !setDoc || !record?.id) return { uploaded: 0, downloaded: 0, skipped: 1 };
        let localRecord = buildLiveRecord(moduleName, record, 0, op, record.updatedAt || new Date().toISOString());
        const permanentMarker = getPermanentTombstone(moduleName, localRecord.id);
        if (permanentMarker) {
          op = 'delete';
          localRecord = {
            ...localRecord,
            updatedAt: getTimeValue(localRecord.updatedAt) >= getTimeValue(permanentMarker.deletedAt) ? localRecord.updatedAt : permanentMarker.deletedAt,
            deletedAt: permanentMarker.deletedAt,
            deviceId:getCloudDeviceId(),
            syncStatus:'deleted',
            deleted:true,
            permanentDelete:true,
            deleteReason:permanentMarker.reason
          };
        }
        const ref = doc(runtime.db, ...liveModulePath(moduleName), localRecord.id);
        const cloudSnap = await getDoc(ref);
        const cloudRecord = cloudSnap.exists() ? cloudSnap.data() : null;
        let localTime = getTimeValue(localRecord.updatedAt);
        const cloudTime = getTimeValue(cloudRecord?.updatedAt);
        let conflictResult = 'upload-local';

        if (permanentMarker && cloudTime >= localTime) {
          const enforcementStamp = new Date(Math.max(Date.now(), cloudTime + 1)).toISOString();
          savePermanentTombstone(moduleName, localRecord.id, enforcementStamp, permanentMarker.reason);
          localRecord = { ...localRecord, updatedAt:enforcementStamp, deletedAt:enforcementStamp, permanentDelete:true, deleted:true, syncStatus:'deleted' };
          localTime = getTimeValue(enforcementStamp);
          conflictResult = 'enforce-permanent-delete';
        }

        if (cloudRecord && cloudTime > localTime && !permanentMarker) {
          conflictResult = 'download-cloud-newer';
          console.info('[NEER sync conflict]', { moduleName, recordId: localRecord.id, reason, localUpdatedAt: localRecord.updatedAt, cloudUpdatedAt: cloudRecord.updatedAt, conflictResult });
          const downloaded = applyLiveRecordToLocal(moduleName, cloudRecord);
          return { uploaded: 0, downloaded, skipped: 0 };
        }

        await setDoc(ref, {
          ...localRecord,
          syncStatus: op === 'delete' ? 'deleted' : 'synced',
          deleted: op === 'delete' ? true : Boolean(localRecord.deleted),
          syncedAt: new Date().toISOString(),
          syncReason: reason
        }, { merge: true });
        updateSyncDebug({ lastUploadModule:moduleName, lastRecordId:localRecord.id, lastError:'', listenerActive:Boolean(cloudRuntimeRef.current.listenerUnsubscribe) });
        console.info('[NEER sync upload]', { moduleName, recordId: localRecord.id, deviceId: localRecord.deviceId, op, reason, localUpdatedAt: localRecord.updatedAt, cloudUpdatedAt: cloudRecord?.updatedAt, conflictResult });
        return { uploaded: 1, downloaded: 0, skipped: 0 };
      };

      const flushPendingSyncQueue = async (reason = 'pending-queue') => {
        if (!cloudRuntimeRef.current.db || !cloudRuntimeRef.current.modules) return { uploaded: 0, downloaded: 0, skipped: 0 };
        const queue = getPendingSyncQueue();
        if (queue.length === 0) return { uploaded: 0, downloaded: 0, skipped: 0 };
        console.info('[NEER sync queue] flushing', { reason, count: queue.length });
        const remaining = [];
        let totals = { uploaded: 0, downloaded: 0, skipped: 0 };
        for (const item of queue) {
          try {
            const result = await uploadLiveRecordToFirestore(item.moduleName, item.record, item.op, reason);
            totals.uploaded += result.uploaded || 0;
            totals.downloaded += result.downloaded || 0;
            totals.skipped += result.skipped || 0;
          } catch (error) {
            remaining.push(item);
            console.error('[NEER sync queue] item failed', { moduleName: item.moduleName, id: item.id, error });
          }
        }
        savePendingSyncQueue(remaining);
        zahiStorage.setItem('neer_fb_pending_sync', remaining.length ? 'true' : 'false');
        if (totals.uploaded) setCloudUploadedCount(prev => { const next = prev + totals.uploaded; zahiStorage.setItem('neer_fb_uploaded_count', String(next)); return next; });
        if (totals.downloaded) setCloudDownloadedCount(prev => { const next = prev + totals.downloaded; zahiStorage.setItem('neer_fb_downloaded_count', String(next)); return next; });
        return totals;
      };

      const uploadAllLocalLiveRecords = async (reason = 'full-local-scan') => {
        const modulesMap = getLiveSyncModules();
        let totals = { uploaded: 0, downloaded: 0, skipped: 0 };
        console.info('[NEER sync] full local scan upload started', { reason, modules: Object.keys(modulesMap) });
        for (const [moduleName, records] of Object.entries(modulesMap)) {
          for (const record of records) {
            const result = await uploadLiveRecordToFirestore(moduleName, record, record.deleted ? 'delete' : 'upsert', reason);
            totals.uploaded += result.uploaded || 0;
            totals.downloaded += result.downloaded || 0;
            totals.skipped += result.skipped || 0;
          }
        }
        if (totals.uploaded) setCloudUploadedCount(prev => { const next = prev + totals.uploaded; zahiStorage.setItem('neer_fb_uploaded_count', String(next)); return next; });
        if (totals.downloaded) setCloudDownloadedCount(prev => { const next = prev + totals.downloaded; zahiStorage.setItem('neer_fb_downloaded_count', String(next)); return next; });
        console.info('[NEER sync] full local scan upload complete', totals);
        return totals;
      };

      // Kept under its original public name because older Windows/Android callers
      // use it. This is the one-shot companion to the onSnapshot live listeners.
      const pullRemoteLiveRecordsOnce = async (db, modules) => {
        const { collection, getDocs } = modules;
        const moduleNames = Object.keys(getLiveSyncModules());
        let remoteRecordsCount = 0;
        const counts = await Promise.all(moduleNames.map(async moduleName => {
          const snapshot = await getDocs(collection(db, ...liveModulePath(moduleName)));
          remoteRecordsCount += snapshot.size || 0;
          let moduleDownloaded = 0;
          snapshot.forEach(docSnap => {
            const remoteRecord = docSnap.data();
            if (!remoteRecord) return;
            moduleDownloaded += applyLiveRecordToLocal(moduleName, remoteRecord);
          });
          return moduleDownloaded;
        }));
        const downloaded = counts.reduce((sum, count) => sum + count, 0);
        const syncDetail = { lastDownloadModule: 'bootstrap', remoteRecordsCount, pendingQueueCount: getPendingSyncQueue().length, listenerActive: Boolean(cloudRuntimeRef.current.listenerUnsubscribe) };
        if (downloaded > 0) {
          setCloudDownloadedCount(prev => {
            const next = prev + downloaded;
            zahiStorage.setItem('neer_fb_downloaded_count', String(next));
            return next;
          });
          forceAppDataChanged('firebase-bootstrap-merged', { ...syncDetail, lastMergeTime: new Date().toISOString(), lastError: '' });
          console.info('[NEER sync] bootstrap remote record download complete', { downloaded });
        } else {
          updateSyncDebug({ ...syncDetail, lastError: '' });
        }
        return downloaded;
      };

      const pullRemoteSectionsOnce = pullRemoteLiveRecordsOnce;

      const startRealtimeCloudListeners = (db, modules) => {
        const { collection, onSnapshot } = modules;
        if (cloudRuntimeRef.current.listenerUnsubscribe) cloudRuntimeRef.current.listenerUnsubscribe();
        const unsubscribers = [];
        Object.keys(getLiveSyncModules()).forEach(moduleName => {
          const recordsRef = collection(db, ...liveModulePath(moduleName));
          const unsub = onSnapshot(recordsRef, (snapshot) => {
            let downloaded = 0;
            const receivedAt = new Date().toISOString();
            const remoteRecordsCount = snapshot.size || 0;
            snapshot.docChanges().forEach(change => {
              const remoteRecord = change.doc.data();
              if (!remoteRecord) {
                console.info('[NEER sync empty snapshot record ignored]', { moduleName });
                return;
              }
              downloaded += applyLiveRecordToLocal(moduleName, remoteRecord);
            });
            if (downloaded > 0) {
              setCloudDownloadedCount(prev => {
                const next = prev + downloaded;
                zahiStorage.setItem('neer_fb_downloaded_count', String(next));
                return next;
              });
              console.info('[NEER sync realtime download]', { moduleName, downloaded });
            }
            zahiStorage.setItem('neer_fb_last_sync', receivedAt);
            setCloudLastSync(receivedAt);
            setCloudError('');
            updateSyncDebug({ lastError:'', lastDownloadModule:moduleName, remoteRecordsCount, pendingQueueCount:getPendingSyncQueue().length, listenerActive:true });
            setCloudStatus('Cloud Mode ON');
          }, (error) => {
            const detail = `${error?.code ? `${error.code}: ` : ''}${error?.message || String(error)}`;
            console.error('[NEER sync] realtime listener error', { moduleName, error });
            zahiStorage.setItem('neer_fb_pending_sync', 'true');
            setCloudError(detail);
            updateSyncDebug({ lastError:detail, lastDownloadModule:moduleName, listenerActive:false, pendingQueueCount:getPendingSyncQueue().length });
            setCloudStatus('Cloud Mode ON - reconnect pending');
            const staleUnsubscribe = cloudRuntimeRef.current.listenerUnsubscribe;
            cloudRuntimeRef.current.listenerUnsubscribe = null;
            cloudRuntimeRef.current.db = null;
            cloudRuntimeRef.current.bootstrapDone = false;
            cloudRuntimeRef.current.nextReconnectAt = Date.now() + 2000;
            if (staleUnsubscribe) setTimeout(() => staleUnsubscribe(), 0);
          });
          unsubscribers.push(unsub);
        });
        cloudRuntimeRef.current.listenerUnsubscribe = () => unsubscribers.forEach(unsub => unsub && unsub());
        updateSyncDebug({ listenerActive:true, connectedDevicesCount:(Array.isArray(devices) ? devices : []).filter(device => device.deleted !== true && device.approvalStatus !== 'Rejected').length });
        console.info('[NEER sync] realtime record listeners started', { modules: Object.keys(getLiveSyncModules()).length });
      };

      const initializeFirebaseRuntime = async () => {
        const config = getSavedFirebaseConfig();
        if (!config.projectId || !config.apiKey) throw new Error('Firebase Project ID and API Key are required.');
        if (currentDeviceBlockReason) throw new Error(currentDeviceBlockReason);
        if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('Internet unavailable. Cloud Mode remains ON but Firebase cannot connect yet.');

        const { appModule, firestoreModule, runtime, sdkVersion } = await loadFirebaseModules();
        const { getFirestore, initializeFirestore, enableIndexedDbPersistence } = firestoreModule;
        const app = zahiCloud.app();
        if (!zahiCloud.auth().currentUser) throw new Error('Cloud sync ke liye email se login zaroori hai.');
        // Records can carry empty (undefined) fields; Firestore must skip them instead of refusing the whole save.
        let db = window.__zahiFirestoreDb;
        if (!db) {
          try { db = initializeFirestore(app, { ignoreUndefinedProperties: true }); }
          catch (error) { db = getFirestore(app); }
          window.__zahiFirestoreDb = db;
        }
        if (enableIndexedDbPersistence && !window.__muFirestorePersistenceAttempted) {
          window.__muFirestorePersistenceAttempted = true;
          try {
            await enableIndexedDbPersistence(db);
            console.info('[Zahi sync] Firestore IndexedDB persistence enabled.');
          } catch (error) {
            if (!['failed-precondition','unimplemented'].some(code => String(error?.code || '').includes(code))) throw error;
            console.warn('[Zahi sync] Firestore persistence unavailable; local JSON queue remains active.', error?.code || error?.message);
          }
        }
        cloudRuntimeRef.current.app = app;
        cloudRuntimeRef.current.db = db;
        cloudRuntimeRef.current.modules = firestoreModule;
        zahiStorage.setItem('neer_fb_last_runtime_project', config.projectId);
        console.info('NEER Firebase runtime:', { ...runtime, sdkVersion });
        return { app, db, modules: firestoreModule };
      };

      const testFirestoreConnection = async (db, modules) => {
        const { doc, setDoc, getDoc } = modules;
        const testRef = doc(db, 'plants', ZAHI_PLANT_ID, 'meta', 'connection_test');
        const testPayload = {
          projectId: getSavedFirebaseConfig().projectId,
          deviceId: getCloudDeviceId(),
          message: 'NEER Firestore connection test',
          testedAt: new Date().toISOString()
        };
        await withFirebaseTimeout(setDoc(testRef, testPayload, { merge: true }), 10000, 'Firestore test write');
        const snap = await withFirebaseTimeout(getDoc(testRef), 10000, 'Firestore test read');
        if (!snap.exists()) throw new Error('Firestore write succeeded but test document could not be read back.');
        return snap.data();
      };

      const syncLocalDataToFirestore = async (reason = 'manual') => {
        const runtime = cloudRuntimeRef.current;
        const onlineAllowed = isCloudOnline || zahiStorage.getItem('neer_fb_online') === 'true';
        if (!onlineAllowed || !runtime.db || !runtime.modules || runtime.isSyncing) return false;
        runtime.isSyncing = true;
        setCloudStatus('Syncing record queue...');
        try {
          const deviceId = getCloudDeviceId();
          const syncedAt = new Date().toISOString();
          console.info('[NEER sync] sync started', { reason, deviceId });
          const { doc, setDoc } = runtime.modules;
          await setDoc(doc(runtime.db, 'plants', ZAHI_PLANT_ID), {
            app: companySettings?.softwareName || 'Zahi Water Management',
            appVersion: APP_VERSION,
            projectId: getSavedFirebaseConfig().projectId,
            deviceId,
            reason,
            updatedAt: syncedAt,
            moduleNames: Object.keys(getLiveSyncModules()),
            offlineJsonPreserved: true
          }, { merge: true });
          const queueTotals = await flushPendingSyncQueue(reason);
          const downloaded = await pullRemoteLiveRecordsOnce(runtime.db, runtime.modules);
          const scanTotals = await uploadAllLocalLiveRecords(reason);
          const pendingAfterSync = getPendingSyncQueue().length;
          zahiStorage.setItem('neer_fb_pending_sync', pendingAfterSync ? 'true' : 'false');
          zahiStorage.setItem('neer_fb_last_sync', syncedAt);
          setCloudLastSync(syncedAt);
          setCloudError('');
          setCloudStatus(pendingAfterSync ? `Cloud Mode ON · ${pendingAfterSync} pending retry` : 'Cloud Mode ON');
          console.info('[NEER sync] sync complete', { reason, queueTotals, downloaded, scanTotals, pendingAfterSync, syncedAt });
          return true;
        } catch (error) {
          const detail = `${error?.code ? `${error.code}: ` : ''}${error?.message || String(error)}`;
          zahiStorage.setItem('neer_fb_pending_sync', 'true');
          setCloudError(detail);
          setCloudStatus('Cloud Mode ON - sync error');
          throw error;
        } finally {
          runtime.isSyncing = false;
        }
      };

      const connectFirebaseAndSync = async (showToast = true) => {
        if (zahiStorage.getItem('neer_fb_online') !== 'true') {
          setCloudStatus('Offline Mode Active');
          updateSyncDebug({ listenerActive:false, lastError:'' });
          return false;
        }
        if (!zahiCloud.available() || !zahiCloud.auth().currentUser) { setCloudStatus('Email login ke baad sync chalega'); return false; }
        if (cloudRuntimeRef.current.isConnecting) return false;
        if (!showToast && Date.now() < Number(cloudRuntimeRef.current.nextReconnectAt || 0)) return false;
        cloudRuntimeRef.current.isConnecting = true;
        setCloudBusy(true);
        setCloudError('');
        setCloudStatus('Connecting to Firestore...');
        try {
          cloudRuntimeRef.current.bootstrapDone = false;
          const { db, modules } = await withFirebaseTimeout(initializeFirebaseRuntime(), 12000, 'Firebase initialization');
          await testFirestoreConnection(db, modules);
          setIsCloudOnline(true);
          cloudRuntimeRef.current.nextReconnectAt = 0;
          setCloudStatus('Uploading pending local changes...');
          const queueTotals = await flushPendingSyncQueue('go-online-pending-first');
          setCloudStatus('Reconciling cloud records...');
          const downloaded = await pullRemoteLiveRecordsOnce(db, modules);
          const scanTotals = await uploadAllLocalLiveRecords('go-online-local-reconcile');
          startRealtimeCloudListeners(db, modules);
          cloudRuntimeRef.current.bootstrapDone = true;
          const pendingAfterConnect = getPendingSyncQueue().length;
          zahiStorage.setItem('neer_fb_pending_sync', pendingAfterConnect ? 'true' : 'false');
          const stamp = new Date().toISOString();
          zahiStorage.setItem('neer_fb_last_sync', stamp);
          setCloudLastSync(stamp);
          setCloudError('');
          setCloudStatus(pendingAfterConnect ? `Cloud Mode ON · ${pendingAfterConnect} pending retry` : 'Cloud Mode ON');
          console.info('[NEER sync] pending-first reconciliation complete', { queueTotals, downloaded, scanTotals, pendingAfterConnect, stamp });
          if (showToast) triggerToast('Cloud Mode ON. Pending changes reconciled and live sync is connected.', 'success');
          return true;
        } catch (error) {
          const detail = `${error?.code ? `${error.code}: ` : ''}${error?.message || String(error)}`;
          cloudRuntimeRef.current.lastError = detail;
          console.error('Firebase online sync failed:', error);
          disconnectFirebaseRuntime('Cloud Mode ON - connection error');
          zahiStorage.setItem('neer_fb_pending_sync', 'true');
          cloudRuntimeRef.current.nextReconnectAt = Date.now() + 4000;
          setCloudStatus(navigator.onLine === false ? 'Cloud Mode ON - internet unavailable' : 'Cloud Mode ON - reconnect pending');
          setCloudError(detail);
          if (showToast) triggerToast(`Firebase error: ${detail}`, 'error');
          return false;
        } finally {
          cloudRuntimeRef.current.isConnecting = false;
          setCloudBusy(false);
        }
      };

      useEffect(() => {
        if (!isCloudOnline) return;
        if (zahiStorage.getItem('neer_fb_online') !== 'true') return;
        if (cloudRuntimeRef.current.db) return;
        connectFirebaseAndSync(false);
      }, [isCloudOnline]);

      useEffect(() => {
        const handleBrowserOnline = () => {
          if (zahiStorage.getItem('neer_fb_online') === 'true') {
            connectFirebaseAndSync(false);
          }
        };
        const handleBrowserOffline = () => {
          if (zahiStorage.getItem('neer_fb_online') === 'true') setCloudStatus('Cloud Mode ON - internet unavailable');
          else setCloudStatus('Offline Mode Active');
        };
        window.addEventListener('online', handleBrowserOnline);
        window.addEventListener('offline', handleBrowserOffline);
        return () => {
          window.removeEventListener('online', handleBrowserOnline);
          window.removeEventListener('offline', handleBrowserOffline);
        };
      }, []);

      useEffect(() => {
        const resumeLiveSync = () => {
          if (document.visibilityState === 'hidden' || navigator.onLine === false) return;
          const wantsCloud = zahiStorage.getItem('neer_fb_online') === 'true';
          if (!wantsCloud) return;
          if (!cloudRuntimeRef.current.db || !cloudRuntimeRef.current.listenerUnsubscribe) {
            connectFirebaseAndSync(false);
          } else if (zahiStorage.getItem('neer_fb_pending_sync') === 'true') {
            syncLocalDataToFirestore('connectivity-resume').catch(error => console.error('[NEER sync] resume sync failed', error));
          }
        };
        const timer = setInterval(resumeLiveSync, 2000);
        window.addEventListener('focus', resumeLiveSync);
        document.addEventListener('visibilitychange', resumeLiveSync);
        return () => {
          clearInterval(timer);
          window.removeEventListener('focus', resumeLiveSync);
          document.removeEventListener('visibilitychange', resumeLiveSync);
        };
      }, []);

      useEffect(() => {
        if (liveSyncRef.current.metadataNormalized) return;
        liveSyncRef.current.metadataNormalized = true;
        const fallbackStamp = '1970-01-01T00:00:00.000Z';
        const normalizeLocalArray = (list, moduleName) => (Array.isArray(list) ? list : []).map((item, index) => ({
          ...withCloudMeta(item, moduleName, index, item?.updatedAt || item?.adminEditedAt || item?.createdAt || item?.date || fallbackStamp),
          syncStatus: item?.syncStatus || 'local',
          deleted: Boolean(item?.deleted)
        }));
        cloudRuntimeRef.current.remoteApplying = true;
        setCustomers(prev => normalizeLocalArray(prev, 'customers'));
        setOrders(prev => normalizeLocalArray(prev, 'customerOrders'));
        setArchivedOrders(prev => normalizeLocalArray(prev, 'archivedOrders'));
        setPayments(prev => normalizeLocalArray(prev, 'payments'));
        setProducts(prev => normalizeLocalArray(prev, 'products'));
        setWholesaleCustomers(prev => normalizeLocalArray(prev, 'wholesaleShops'));
        setWholesaleOrders(prev => normalizeLocalArray(prev, 'wholesaleOrders'));
        setInventoryMovements(prev => normalizeLocalArray(prev, 'inventoryMovements'));
        setExpenses(prev => normalizeLocalArray(prev, 'expenses'));
        setFixedExpenses(prev => normalizeLocalArray(prev, 'fixedExpenses'));
        setHandovers(prev => normalizeLocalArray(prev, 'handovers'));
        setRiders(prev => normalizeLocalArray(prev, 'riders'));
        setStaff(prev => normalizeLocalArray(prev, 'staff'));
        setStoreItems(prev => normalizeLocalArray(prev, 'storeItems'));
        setStoreMovements(prev => normalizeLocalArray(prev, 'storeMovements'));
        setSuppliers(prev => normalizeLocalArray(prev, 'suppliers'));
        setPurchases(prev => normalizeLocalArray(prev, 'purchases'));
        setSupplierPayments(prev => normalizeLocalArray(prev, 'supplierPayments'));
        setActivityLogs(prev => normalizeLocalArray(prev, 'activityLogs'));
        setDevices(prev => normalizeLocalArray(prev, 'devices'));
        setRecycleBin(prev => normalizeLocalArray(prev, 'recycleBin'));
        setNotifications(prev => normalizeLocalArray(prev, 'notifications'));
        setEmptyJarMovements(prev => normalizeLocalArray(prev, 'emptyJarMovements'));
        setTimeout(() => { cloudRuntimeRef.current.remoteApplying = false; }, 900);
      }, []);

      useEffect(() => {
        const modulesMap = getLiveSyncModules();
        const currentMaps = {};
        Object.entries(modulesMap).forEach(([moduleName, records]) => {
          currentMaps[moduleName] = mapRecordsById(records, moduleName);
        });

        if (!liveSyncRef.current.scanReady) {
          liveSyncRef.current.moduleMaps = currentMaps;
          liveSyncRef.current.scanReady = true;
          console.info('[NEER sync] local baseline ready', { modules: Object.keys(currentMaps).length });
          return;
        }

        if (cloudRuntimeRef.current.remoteApplying) {
          liveSyncRef.current.moduleMaps = currentMaps;
          console.info('[NEER sync] local watcher ignored remote-applied state update');
          return;
        }

        const previousMaps = liveSyncRef.current.moduleMaps || {};
        let queued = 0;
        Object.entries(currentMaps).forEach(([moduleName, currentMap]) => {
          const prevMap = previousMaps[moduleName] || {};
          Object.entries(currentMap).forEach(([id, record]) => {
            const old = prevMap[id];
            if (!old || JSON.stringify({ ...old, syncStatus: undefined, deviceId: undefined }) !== JSON.stringify({ ...record, syncStatus: undefined, deviceId: undefined })) {
              const freshStamp = new Date().toISOString();
              if (moduleName === 'settings') zahiStorage.setItem('neer_settings_sync_stamp', freshStamp);
              if (moduleName === 'inventoryOpening') zahiStorage.setItem(`neer_inventory_opening_stamp_${id}`, freshStamp);
              queueLiveRecord(moduleName, { ...record, updatedAt: freshStamp, deviceId: getCloudDeviceId(), syncStatus: 'pending' }, record.deleted ? 'delete' : 'upsert');
              queued += 1;
            }
          });
          Object.entries(prevMap).forEach(([id, oldRecord]) => {
            if (!currentMap[id]) {
              const freshStamp = new Date().toISOString();
              if (moduleName === 'settings') zahiStorage.setItem('neer_settings_sync_stamp', freshStamp);
              if (moduleName === 'inventoryOpening') zahiStorage.setItem(`neer_inventory_opening_stamp_${id}`, freshStamp);
              queueLiveRecord(moduleName, { ...oldRecord, updatedAt: freshStamp, deletedAt:freshStamp, deletedBy:currentUser?.user || 'System', deletedDeviceId:getCloudDeviceId(), deviceId: getCloudDeviceId(), syncStatus: 'deleted', deleted: true }, 'delete');
              queued += 1;
            }
          });
        });
        liveSyncRef.current.moduleMaps = currentMaps;
        if (queued > 0) console.info('[NEER sync] local changes queued', { queued });
        if (!isCloudOnline || !cloudRuntimeRef.current.db || !cloudRuntimeRef.current.bootstrapDone) return;
        if (cloudRuntimeRef.current.syncTimer) clearTimeout(cloudRuntimeRef.current.syncTimer);
        cloudRuntimeRef.current.syncTimer = setTimeout(() => {
          flushPendingSyncQueue('auto-local-change').catch(error => {
            const detail = `${error?.code ? `${error.code}: ` : ''}${error?.message || String(error)}`;
            setCloudError(detail);
          });
        }, 150);
        return () => {
          if (cloudRuntimeRef.current.syncTimer) clearTimeout(cloudRuntimeRef.current.syncTimer);
        };
      }, [customers, orders, archivedOrders, payments, expenses, fixedExpenses, products, inventoryOpening, inventoryMovements, wholesaleCustomers, wholesaleOrders, distributors, distributorOrders, distributorPayments, distributorPrices, staff, riders, handovers, storeItems, storeMovements, suppliers, purchases, supplierPayments, activityLogs, devices, recycleBin, notifications, emptyJarMovements, companySettings, printSettings, categorySettings, invoiceCounter, depositSlipCounter, checkinDate, isCloudOnline]);

      useEffect(() => {
        const root = document.querySelector('.neer-main');
        if (!root) return undefined;
        let frame = 0;
        const enhanceTables = () => {
          frame = 0;
          root.querySelectorAll('table').forEach(table => {
            if (table.closest('#thermal-print-area') || table.dataset.responsiveReady === 'true') return;
            const headers = Array.from(table.querySelectorAll('thead th')).map(cell => String(cell.textContent || '').trim());
            if (!headers.length) return;
            table.classList.add('neer-screen-table');
            if (headers.length >= 4) table.classList.add('mobile-card-table');
            if (/actions?/i.test(headers[headers.length - 1])) table.classList.add('has-action-column');
            table.querySelectorAll('tbody tr').forEach(row => Array.from(row.children).forEach((cell, index) => {
              if (!cell.dataset.label) cell.dataset.label = headers[index] || `Column ${index + 1}`;
            }));
            table.dataset.responsiveReady = 'true';
          });
        };
        const scheduleEnhance = () => {
          if (frame) return;
          frame = requestAnimationFrame(enhanceTables);
        };
        enhanceTables();
        const observer = new MutationObserver(scheduleEnhance);
        observer.observe(root, { childList:true, subtree:true });
        return () => {
          observer.disconnect();
          if (frame) cancelAnimationFrame(frame);
        };
      }, [currentUser?.id]);

      const triggerToast = (message, type = 'success') => {
        setToast({ visible: true, message, type });
        setTimeout(() => {
          setToast(prev => ({ ...prev, visible: false }));
        }, 3000);
      };

      const triggerConfirmModal = (title, message, type, onConfirm) => {
        setModal({
          visible: true,
          title,
          message,
          type,
          onConfirm: () => {
            onConfirm();
            setModal(prev => ({ ...prev, visible: false }));
          },
          onCancel: () => setModal(prev => ({ ...prev, visible: false })),
          showCancel: true
        });
      };

      // Formats the selected document data structure for POS-80 print media and executes native window.print()
      const triggerThermalPrint = (type, payload) => {
        setPrintData({ type, payload, copies:Math.max(1, Number(printSettings?.copies || 1)) });
        setTimeout(() => {
          window.print();
        }, 80);
      };

      const buildTestReceipt = () => ({
        invoiceId:'TEST-001',
        date:getLocalISODate(),
        saleTime:formatReceiptTime(),
        customerName:'Test Customer',
        customerPhone:'03000000000',
        customerType:'Regular Customer',
        staff:currentUser?.user || 'Admin',
        items:[{ name:'19 Liter Jar (Test)', qty:1, rate:100, amount:100 }],
        subtotal:100,
        discount:0,
        previousBalance:0,
        total:100,
        paidAmount:100,
        newBalance:0,
        cashReceived:100,
        changeDue:0,
        paymentMode:'Cash',
        paymentMethod:'Received',
        paymentStatus:'PAID',
        paymentStatusLabel:'PAID'
      });
      const previewTestReceipt = () => setActiveReceiptPreview(buildTestReceipt());
      const printTestReceipt = () => triggerThermalPrint('invoice', buildTestReceipt());

      // Formulate billing receipt object for print
      const handlePrintInvoice = (invoiceObj, options = {}) => {
        if (!hasPermission('print')) return triggerToast('Access Denied: Print permission required.', 'error');
        if (!invoiceObj) return;
        
        // Match cart configuration inside print output structure
        let cartItems = invoiceObj.items || (invoiceObj.fullCart ? invoiceObj.fullCart.map(item => {
          return {
            name: getSchemeFreeQty(item) > 0 ? `${item.name} (Free ${getSchemeFreeQty(item)})` : item.name,
            qty: getSchemeFreeQty(item) > 0 ? `${getLinePaidQty(item)}+${getSchemeFreeQty(item)}F` : getLinePaidQty(item),
            paidQty:getLinePaidQty(item),
            freeQty:getSchemeFreeQty(item),
            rate: item.retail,
            amount: getLineRevenue(item, item.retail)
          };
        }) : []);
        if ((!cartItems || cartItems.length === 0) && (invoiceObj.product || invoiceObj.productId)) {
          const product = products.find(item => item.id === (invoiceObj.product || invoiceObj.productId));
          const freeQty = getSchemeFreeQty(invoiceObj);
          const paidQty = getLinePaidQty(invoiceObj);
          const rate = Number(invoiceObj.rate ?? product?.retail) || 0;
          cartItems = [{
            name:`${product?.name || invoiceObj.productName || 'Water Supply Item'}${freeQty>0?` (Free ${freeQty})`:''}`,
            qty:freeQty>0?`${paidQty}+${freeQty}F`:paidQty,
            paidQty,
            freeQty,
            rate,
            amount:paidQty * rate
          }];
        }

        const subTotal = invoiceObj.subtotal || cartItems.reduce((acc, curr) => acc + curr.amount, 0);
        const netTotal = invoiceObj.totalBill !== undefined ? invoiceObj.totalBill : (invoiceObj.total || subTotal);
        const paidAmount = Number(invoiceObj.paidAmount ?? invoiceObj.cashReceived ?? 0) || 0;
        const previousBalance = Number(invoiceObj.previousBalance ?? 0) || 0;
        const newBalance = Number(invoiceObj.newBalance ?? calcLedgerBalance(previousBalance, netTotal, paidAmount)) || 0;
        const paymentMode = invoiceObj.paymentMode || invoiceObj.paymentMethod || invoiceObj.collectionMode || 'Cash';
        const normalizedPaymentMode = String(paymentMode).toLowerCase().includes('online') || String(paymentMode).toLowerCase().includes('bank') || String(paymentMode).toLowerCase().includes('jazz')
          ? 'JazzCash / Bank'
          : (String(paymentMode).toLowerCase().includes('credit') || String(paymentMode).toLowerCase().includes('udhaar') || String(paymentMode).toLowerCase().includes('pending') ? 'Credit Account' : 'Cash');
        const paymentStatus = invoiceObj.paymentStatusLabel || (newBalance <= 0 ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID');
        const receiptTitle = invoiceObj.receiptTitle || (netTotal === 0 && paidAmount > 0 ? 'CASH DEPOSIT SLIP' : 'INVOICE');

        const structuredReceipt = {
          invoiceId: invoiceObj.id || invoiceObj.invoiceId,
          date: invoiceObj.date,
          saleTime: invoiceObj.saleTime || (invoiceObj.createdAt ? formatReceiptTime(invoiceObj.createdAt) : (invoiceObj.time && invoiceObj.time !== 'Asap' ? invoiceObj.time : '--:--')),
          customerName: invoiceObj.customerName,
          customerPhone: invoiceObj.customerPhone || "N/A",
          customerType: invoiceObj.customerType || (invoiceObj.isWholesale ? 'Wholesale Shop' : (invoiceObj.customerName && invoiceObj.customerName !== 'Walk-In Customer' ? 'Regular Customer' : 'Walk-In Customer')),
          receiptTitle,
          items: cartItems,
          subtotal: subTotal,
          discount: Number(invoiceObj.discount ?? Math.max(0, subTotal - netTotal)) || 0,
          previousBalance,
          currentBill: netTotal,
          paidAmount,
          newBalance,
          signedBalanceLabel: formatLedgerBalance(newBalance),
          total: netTotal,
          hasCashTender: invoiceObj.cashReceived !== undefined && invoiceObj.cashReceived !== null,
          cashReceived: Number(invoiceObj.cashReceived) || 0,
          changeDue: Number(invoiceObj.changeDue) || 0,
          paymentMethod: normalizedPaymentMode,
          paymentStatus,
          staff: invoiceObj.staff || currentUser.user,
          rider: invoiceObj.riderName || "",
          copyLabel: options.duplicate ? 'DUPLICATE COPY' : (options.reprint ? 'REPRINT COPY' : (invoiceObj.copyLabel || ''))
        };

        if (options.mode === 'print' || options.mode === 'pdf') {
          triggerThermalPrint('invoice', structuredReceipt);
          triggerToast(options.mode === 'pdf' ? 'Print dialog opened. Select Save as PDF.' : 'Invoice sent to print dialog.', 'success');
          return structuredReceipt;
        }

        if (printSettings?.autoPrint && options.forcePreview !== true) {
          triggerThermalPrint('invoice', structuredReceipt);
          triggerToast('Saved and sent to printer.', 'success');
          return structuredReceipt;
        }

        // Auto Print OFF: keep safe preview/manual print flow.
        setActiveReceiptPreview(structuredReceipt);
        return structuredReceipt;
      };

      const viewInvoiceCopy = invoice => handlePrintInvoice(invoice, { mode:'preview', forcePreview:true });
      const reprintInvoiceCopy = invoice => handlePrintInvoice(invoice, { mode:'print', reprint:true });
      const downloadInvoicePDF = invoice => handlePrintInvoice(invoice, { mode:'pdf' });
      const openDuplicateInvoiceCopy = invoice => handlePrintInvoice(invoice, { mode:'preview', forcePreview:true, duplicate:true });

      // Formulate ledger summary object for print
      const handlePrintLedgerThermal = () => {
        if (!hasPermission('print')) {
          triggerToast('Print permission required.', 'error');
          return;
        }
        const targetCust = customers.find(c => c.id === ledgerLookupId);
        if (!targetCust) {
          triggerToast("Please select a customer first!", "error");
          return;
        }
        triggerThermalPrint('ledger', {
          customerName: targetCust.name,
          customerPhone: targetCust.phone,
          customerRoute: targetCust.area,
          currentBalance: targetCust.creditBalance,
          emptyJars: targetCust.emptyGallons,
          logs: customerStatementLogs,
          printedAt: checkinDate
        });
      };

      const handlePrintCustomerLedgerQuick = (customer) => {
        if (!hasPermission('print')) {
          triggerToast('Print permission required.', 'error');
          return;
        }
        if (!customer?.id) {
          triggerToast('Please select a customer first!', 'error');
          return;
        }

        const quickLogs = [];
        const collectOrder = (o) => {
          if (o?.customerId === customer.id && o?.status === 'Delivered') {
            const total = Number(o.totalBill) || (Number(products.find(p => p.id === o.product)?.retail || 0) * Number(o.qty || 0));
            const paid = Number(o.paidAmount ?? o.cashReceived ?? (o.paymentStatus === 'Received' ? total : 0)) || 0;
            const previous = Number(o.previousBalance || 0);
            const balance = Number(o.newBalance ?? calcLedgerBalance(previous, total, paid));
            const details = o.fullCart ? o.fullCart.map(item => `${item.qty}x ${item.name}`).join(', ') : `${o.qty || 1}x ${products.find(p => p.id === o.product)?.name || o.product || 'Product'}`;
            quickLogs.push({
              date: o.date,
              type: 'Invoice',
              detail: `${o.id || o.invoiceNo} - ${details} | Prev ${formatLedgerBalance(previous)} | Bill Rs. ${total.toLocaleString()} | Paid Rs. ${paid.toLocaleString()} | Balance ${formatLedgerBalance(balance)}`,
              debit: total,
              credit: paid,
              balance,
              paymentMode: o.collectionMode || o.paymentMethod || 'Credit Account'
            });
          }
        };

        orders.forEach(collectOrder);
        archivedOrders.forEach(collectOrder);
        payments.forEach(p => {
          if (p?.customerId === customer.id) {
            quickLogs.push({
              date: p.date,
              type: 'Recovery Payment',
              detail: `${p.id} - Payment Received: ${p.notes || 'Recovery'} | Prev ${formatLedgerBalance(p.previousBalance || 0)} | Paid Rs. ${Number(p.amount || 0).toLocaleString()} | Balance ${formatLedgerBalance(p.newBalance || 0)}`,
              debit: 0,
              credit: p.amount,
              balance: Number(p.newBalance || 0),
              paymentMode: p.collectionMode || p.paymentMethod || 'Counter Cash'
            });
          }
        });

        quickLogs.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
        setLedgerLookupId(customer.id);
        triggerThermalPrint('ledger', {
          customerName: customer.name,
          customerPhone: customer.phone,
          customerRoute: customer.area,
          currentBalance: customer.creditBalance,
          emptyJars: customer.emptyGallons,
          logs: quickLogs,
          printedAt: checkinDate
        });
      };

      const handleAddCounterProduct = (product) => {
        playWaterSound();
        const unit = product.saleUnit || ((product.unitType === 'Bottle' && getPackUnits(product) === 1) ? 'Single' : 'Pack');
        const salePrice = getUnitPrice(product, unit);
        setCounterCart(prev => {
          const exists = prev.find(item => item.id === product.id);
          if (exists) {
            return prev.map(item => item.id === product.id ? { ...item, qty: item.qty + 1 } : item);
          }
          return [...prev, { ...product, unit, retail:salePrice, qty:1, freeQty:0 }];
        });
        setCounterSearchQuery('');
      };

      const handleUpdateCartQty = (prodId, newQty) => {
        if (newQty <= 0) {
          setCounterCart(prev => prev.filter(item => item.id !== prodId));
          return;
        }
        setCounterCart(prev => prev.map(item => item.id === prodId ? { ...item, qty: Number(newQty) } : item));
      };

      const handleUpdateCartFreeQty = (prodId, newQty) => {
        setCounterCart(prev => prev.map(item => item.id === prodId ? { ...item, freeQty:Math.max(0, Number(newQty) || 0) } : item));
      };

      const counterCartCalculations = useMemo(() => {
        const subtotal = counterCart.reduce((sum, item) => sum + getLineRevenue(item, item.retail), 0);
        const rawDiscount = Math.max(0, Number(counterDiscount) || 0);
        const discountAmount = counterDiscountMode === '%' ? Math.min(subtotal, (subtotal * Math.min(rawDiscount, 100)) / 100) : Math.min(subtotal, rawDiscount);
        const total = Math.max(0, subtotal - discountAmount);
        return { subtotal, discountAmount, total };
      }, [counterCart, counterDiscount, counterDiscountMode]);

      const counterCashCalculation = useMemo(() => {
        const received = Math.max(0, Number(counterTenderedAmount) || 0);
        const selectedCustomer = customers.find(customer => customer.id === counterCustId);
        const accountPayable = counterCartCalculations.total + Math.max(0, Number(selectedCustomer?.creditBalance) || 0);
        const changeDue = counterPaymentMethod === 'Received' ? Math.max(0, received - accountPayable) : 0;
        const shortAmount = counterPaymentMethod === 'Received' ? Math.max(0, counterCartCalculations.total - received) : 0;
        return { received, changeDue, shortAmount, accountPayable };
      }, [counterTenderedAmount, counterPaymentMethod, counterCartCalculations.total, counterCustId, customers]);

      const handleCounterSaleCheckout = (e) => {
        e.preventDefault();
        if (counterCart.length === 0) {
          triggerToast("Cart is empty!", "error");
          return;
        }

        const generatedInvoiceId = formatInvoiceId(invoiceCounter);
        const activeCustomerObj = customers.find(c => c.id === counterCustId);
        const isOnlinePayment = counterPaymentMethod === 'Online';
        const saleTime = formatReceiptTime();
        const saleStamp = new Date().toISOString();
        const previousBalance = activeCustomerObj ? Number(activeCustomerObj.creditBalance || 0) : 0;
        const paidAmount = counterPaymentMethod === 'Received' ? counterCashCalculation.received : (isOnlinePayment ? counterCartCalculations.total : 0);
        const ledgerPaidAmount = activeCustomerObj ? Math.min(Math.max(0, counterCartCalculations.total + previousBalance), paidAmount) : Math.min(counterCartCalculations.total, paidAmount);
        const currentBillPaid = Math.min(counterCartCalculations.total, ledgerPaidAmount);
        const previousBalancePaid = activeCustomerObj ? Math.max(0, ledgerPaidAmount - currentBillPaid) : 0;
        const newCurrentBalance = activeCustomerObj ? calcLedgerBalance(previousBalance, counterCartCalculations.total, ledgerPaidAmount) : 0;
        if (counterPaymentMethod === 'Received' && counterTenderedAmount === '') {
          triggerToast("Enter Received Cash amount before finalizing.", "error");
          return;
        }
        if (!hasStock(counterCart.map(item => ({ id:item.id, unit:item.unit || 'Pack', qty:getLineDeliveredQty(item) })))) return;
        if (counterPaymentMethod === 'Received' && counterCashCalculation.received < counterCartCalculations.total) {
          triggerToast(`Cash received is short by Rs. ${counterCashCalculation.shortAmount}.`, "error");
          return;
        }
        const billingDetails = {
          invoiceId: generatedInvoiceId,
          date: checkinDate,
          saleTime,
          customerName: activeCustomerObj ? activeCustomerObj.name : "Walk-In Customer",
          customerPhone: activeCustomerObj ? activeCustomerObj.phone : "N/A",
          items: counterCart.map(item => ({ name: item.freeQty > 0 ? `${item.name} (Free ${item.freeQty})` : item.name, qty:item.freeQty > 0 ? `${item.qty}+${item.freeQty}F` : item.qty, paidQty:item.qty, freeQty:Number(item.freeQty)||0, rate:item.retail, amount:getLineRevenue(item, item.retail) })),
          subtotal: counterCartCalculations.subtotal,
          discount: counterCartCalculations.discountAmount,
          total: counterCartCalculations.total,
          cashReceived: counterPaymentMethod === 'Received' ? counterCashCalculation.received : 0,
          changeDue: counterPaymentMethod === 'Received' ? counterCashCalculation.changeDue : 0,
          previousBalance,
          paidAmount: ledgerPaidAmount,
          accountPaymentAmount:ledgerPaidAmount,
          recoveryApplied:previousBalancePaid,
          newBalance: newCurrentBalance,
          customerType: activeCustomerObj ? 'Regular Customer' : 'Walk-In Customer',
          paymentMode: isOnlinePayment ? 'Bank / Online' : (counterPaymentMethod === 'Received' ? 'Cash' : 'Credit Account'),
          paymentStatusLabel: newCurrentBalance <= 0 ? 'PAID' : ledgerPaidAmount > 0 ? 'PARTIAL' : 'UNPAID',
          paymentMethod: isOnlinePayment ? 'Bank / Online' : (counterPaymentMethod === 'Received' ? 'Cash' : 'Credit Account'),
          staff: currentUser.user
        };

        if (counterPaymentMethod === 'Pending' && !counterCustId) {
          triggerToast("Must select an existing customer for Udhaar transactions!", "error");
          return;
        }

        const loggedOrder = {
          id: generatedInvoiceId,
          customerId: counterCustId || 'C-WALKIN',
          customerName: activeCustomerObj ? activeCustomerObj.name : "Walk-In Customer",
          product: counterCart[0].id, 
          qty: counterCart[0].qty,
          freeQty: Number(counterCart[0].freeQty) || 0,
          time: 'Retail Checkout Desk',
          priority: 'Normal',
          status: 'Delivered',
          paymentStatus: isOnlinePayment ? 'Received' : counterPaymentMethod,
          paymentMethod: isOnlinePayment ? 'Online' : (counterPaymentMethod === 'Received' ? 'Counter Cash' : 'Udhaar'),
          collectionMode: isOnlinePayment ? 'Online' : (counterPaymentMethod === 'Received' ? 'Counter Cash' : 'Udhaar'),
          date: checkinDate,
          saleTime,
          createdAt: saleStamp,
          staff: currentUser.user,
          isCounterSale: true,
          inventoryTracked: true,
          fullCart: counterCart,
          invoiceNo: generatedInvoiceId,
          subtotal: counterCartCalculations.subtotal,
          discount: counterCartCalculations.discountAmount,
          totalBill: counterCartCalculations.total,
          previousBalance,
          paidAmount: currentBillPaid,
          accountPaymentAmount:ledgerPaidAmount,
          recoveryApplied:previousBalancePaid,
          newBalance: newCurrentBalance,
          cashReceived: counterPaymentMethod === 'Received' ? counterCashCalculation.received : 0,
          changeDue: counterPaymentMethod === 'Received' ? counterCashCalculation.changeDue : 0
        };

        setOrders(prev => [...prev, loggedOrder]);

        if (activeCustomerObj && previousBalancePaid > 0) {
          const recoveryRecord = {
            id:`POS-REC-${Date.now()}`,
            recordNo:createSequenceId('REC', payments),
            customerId:activeCustomerObj.id,
            customerName:activeCustomerObj.name,
            customerPhone:activeCustomerObj.phone || 'N/A',
            amount:previousBalancePaid,
            date:checkinDate,
            time:saleTime,
            createdAt:saleStamp,
            updatedAt:saleStamp,
            notes:`Previous balance received with ${generatedInvoiceId}`,
            staff:currentUser.user,
            collectionMode:isOnlinePayment ? 'Online' : 'Counter Cash',
            paymentMethod:isOnlinePayment ? 'Online' : 'Cash',
            collectionSource:isOnlinePayment ? 'Online' : 'Counter',
            sourceOrderId:generatedInvoiceId,
            previousBalance,
            newBalance:Math.max(0, previousBalance - previousBalancePaid),
            deviceId:getCloudDeviceId(),
            syncStatus:'pending',
            deleted:false
          };
          setPayments(prev => [...prev, recoveryRecord]);
        }

        if (activeCustomerObj) {
          setCustomers(prev => prev.map(c => {
            if (c.id === counterCustId) {
              return {
                ...c,
                creditBalance: newCurrentBalance
              };
            }
            return c;
          }));
        }

        setInvoiceCounter(prev => prev + 1);
        recordActivity('Order added', 'Counter POS', `${generatedInvoiceId} - ${loggedOrder.customerName} - Rs. ${counterCartCalculations.total}`);

        triggerConfirmModal(
          "Sale Completed!",
          `Receipt ${generatedInvoiceId} closed as ${counterPaymentMethod === 'Online' ? 'Online Paid' : counterPaymentMethod === 'Received' ? `Paid Cash  -  Change Due Rs. ${counterCashCalculation.changeDue}` : 'Udhaar On-Account'}. Print receipt now?`,
          "success",
          () => {
            handlePrintInvoice(billingDetails);
          }
        );

        setCounterCart([]);
        setCounterDiscount(0);
        setCounterTenderedAmount('');
        setCounterCustId('');
      };

      const routesList = useMemo(() => {
        return [...new Set([...(categorySettings?.routeNames || []), ...customers.filter(c => c.activeStatus).map(c => c.area)].filter(Boolean))];
      }, [customers, categorySettings]);

      useEffect(() => {
        if (selectedCheckinRoute !== 'All' && routesList.length > 0 && !routesList.includes(selectedCheckinRoute)) {
          setSelectedCheckinRoute('All');
        }
      }, [routesList, selectedCheckinRoute]);

      useEffect(() => {
        const initialStates = {};
        customers.forEach(cust => {
          initialStates[cust.id] = {
            productId: 'prod-19l', 
            qty: 1,
            returnedEmpties: 1,
            paymentStatus: 'Received', 
            riderId: '',
            selected: true
          };
        });
        setCheckinStates(prev => {
          const merged = { ...initialStates };
          Object.keys(prev).forEach(key => {
            if (prev[key]) merged[key] = prev[key];
          });
          return merged;
        });
      }, [customers, checkinDate]);

      const pendingOrdersMap = useMemo(() => {
        const map = {};
        orders.forEach(o => {
          if (o?.date === checkinDate && o?.status === 'Pending' && o?.customerId) {
            map[o.customerId] = o;
          }
        });
        return map;
      }, [orders, checkinDate]);

      const processedOrdersMap = useMemo(() => {
        const map = {};
        const allOrders = [...orders, ...archivedOrders];
        allOrders.forEach(o => {
          if (o?.date === checkinDate && o?.customerId && (o?.status === 'Delivered' || o?.status === 'Cancelled')) {
            map[o.customerId] = {
              status: o.status,
              paymentStatus: o.paymentStatus,
              product: o.product,
              qty: o.qty,
              riderName: o.riderName || ''
            };
          }
        });
        return map;
      }, [orders, archivedOrders, checkinDate]);

      const startOrderSettlement = (order) => {
        setActiveOrderToSettle(order);
        setReturnedEmptiesCount(order.qty); 
        setSettlePaymentType('Received'); 
        setSettlementRiderId(order.riderId || '');
        setSettlementRecoveryAmount(0);
        setSettleModalOpen(true);
      };
      const startOrderSettlementWithType = (order, paymentType) => {
        setActiveOrderToSettle(order);
        setReturnedEmptiesCount(order.qty || 0);
        setSettlePaymentType(paymentType);
        setSettlementRiderId(order.riderId || '');
        setSettlementRecoveryAmount(0);
        setSettleModalOpen(true);
      };

      const handleInstantDeliveryConfirm = (customer, actionType) => {
        if (actionType === 'Cancelled' && currentUser?.role === 'Staff') {
          triggerToast("Admin permission required to cancel delivery visits!", "error");
          return;
        }

        const config = checkinStates[customer.id] || {
          productId: 'prod-19l',
          qty: 1,
          returnedEmpties: 1
        };
        if (actionType !== 'Cancelled' && !hasStock([{ id:config.productId, qty:Number(config.qty) }])) return;

        const routeRider = activeRiders.find(rider => rider.id === (config.riderId || selectedRouteRiderId));
        if (!routeRider) {
          triggerToast(`Select a rider for ${customer.name} before confirming.`, "error");
          return;
        }

        const product = products.find(p => p.id === config.productId);
        const billingValue = product ? product.retail * Number(config.qty) : 0;
        const genInvoiceId = formatInvoiceId(invoiceCounter);

        if (actionType === 'Cancelled') {
          const loggedOrder = {
            id: genInvoiceId,
            customerId: customer.id,
            customerName: customer.name,
            product: config.productId,
            qty: Number(config.qty),
            time: 'Daily Route Run',
            priority: 'Normal',
            status: 'Cancelled',
            paymentStatus: 'Cancelled',
            date: checkinDate,
            staff: currentUser.user,
            riderId: routeRider.id,
            riderName: routeRider.name,
            assignedAt: new Date().toISOString(),
            invoiceNo: genInvoiceId
          };

          setOrders(prev => [...prev, loggedOrder]);
          setInvoiceCounter(prev => prev + 1);
          triggerToast(`Order Cancelled for ${customer.name}!`, "info");
          playWaterSound();
          return;
        }

        const loggedOrder = {
          id: genInvoiceId,
          customerId: customer.id,
          customerName: customer.name,
          product: config.productId,
          qty: Number(config.qty),
          time: 'Daily Route Run',
          priority: 'Normal',
          status: 'Delivered', 
          paymentStatus: actionType === 'Online' ? 'Received' : actionType,
          paymentMethod: actionType === 'Online' ? 'Online' : (actionType === 'Received' ? 'Rider Cash' : 'Udhaar'),
          collectionMode: actionType === 'Online' ? 'Rider Online' : (actionType === 'Received' ? 'Rider Cash' : 'Udhaar'),
          date: checkinDate,
          staff: currentUser.user,
          riderId: routeRider.id,
          riderName: routeRider.name,
          assignedAt: new Date().toISOString(),
          invoiceNo: genInvoiceId,
          inventoryTracked: true
        };

        setOrders(prev => [...prev, loggedOrder]);
        setInvoiceCounter(prev => prev + 1);

        setCustomers(prev => prev.map(c => {
          if (c.id === customer.id) {
            let additionalUdhaar = actionType === 'Pending' ? billingValue : 0;
            let calculatedEmpties = c.emptyGallons;

            if (config.productId === 'prod-19l') {
              const jarDifference = Number(config.qty) - Number(config.returnedEmpties);
              calculatedEmpties += jarDifference;
            }

            return {
              ...c,
              emptyGallons: Math.max(0, calculatedEmpties),
              creditBalance: c.creditBalance + additionalUdhaar
            };
          }
          return c;
        }));

        triggerToast(`Confirmed! ${customer.name} marked as ${actionType === 'Online' ? 'Rider Online' : actionType === 'Received' ? 'Cash Spot' : 'Udhaar On-Account'}`, "success");
      };

      // Handle Quick Registration in Dispatch Tab
      const handleDispatchQuickRegister = (e) => {
        e.preventDefault();
        if (!quickRegName.trim() || !quickRegPhone.trim() || !quickRegAddress.trim() || !quickRegRoute.trim()) {
          triggerToast("Please fill in all customer details!", "error");
          return;
        }

        const id = createSequenceId('CUS', customers);
        const stamp = new Date().toISOString();
        const newCust = {
          id,
          name: quickRegName.trim(),
          phone: quickRegPhone.trim(),
          address: quickRegAddress.trim(),
          area: quickRegRoute.trim(),
          emptyGallons: Number(quickRegEmpties) || 0,
          creditBalance: 0,
          preferredProductId: quickRegProductId,
          activeStatus: true,
          date: checkinDate,
          createdAt: stamp,
          updatedAt: stamp,
          deviceId: getCloudDeviceId(),
          syncStatus: 'pending',
          deleted: false
        };

        setCustomers(prev => [...prev, newCust]);
        
        // Auto-select / bind this newly registered customer for booking
        setManualPhone(quickRegPhone.trim());
        setManualName(quickRegName.trim());
        setManualAddress(quickRegAddress.trim());
        setManualRouteArea(quickRegRoute.trim());
        setManualStartingEmpties(Number(quickRegEmpties) || 0);
        setOrderProdId(quickRegProductId);

        // Reset inputs
        setQuickRegName('');
        setQuickRegPhone('');
        setQuickRegAddress('');
        setQuickRegRoute('');
        setQuickRegEmpties(0);
        setQuickRegProductId(products[0]?.id || 'prod-19l');

        playWaterSound();
        triggerToast("Customer profile created! Linked to Book Dispatch form.", "success");
      };

      // Integrated Quick Autofill Route Suggestion in Quick Register Form
      const handleQuickRegRouteSuggest = (val) => {
        setQuickRegRoute(val);
        if (!val.trim()) {
          setDispatchRouteSuggestions([]);
          return;
        }
        const uniqueAreas = [...new Set(customers.map(c => c.area))];
        const matched = uniqueAreas.filter(area => 
          area.toLowerCase().includes(val.toLowerCase())
        );
        setDispatchRouteSuggestions(matched);
      };

      const handleManualPhoneChange = (val) => {
        setManualPhone(val);
        if (val.trim().length > 1) {
          const matches = customers.filter(c => 
            c.phone.includes(val) || 
            c.name.toLowerCase().includes(val.toLowerCase())
          );
          setManualSuggestions(matches);
          setShowManualSugg(true);
        } else {
          setManualSuggestions([]);
          setShowManualSugg(false);
        }
        setActiveSuggIdx(-1);
      };

      const handleManualNameChange = (val) => {
        setManualName(val);
        if (val.trim().length > 1) {
          const matches = customers.filter(c => 
            c.name.toLowerCase().includes(val.toLowerCase()) ||
            c.phone.includes(val)
          );
          setManualSuggestions(matches);
          setShowManualSugg(true);
        } else {
          setManualSuggestions([]);
          setShowManualSugg(false);
        }
        setActiveSuggIdx(-1);
      };

      const handleManualKeyDown = (e) => {
        if (!showManualSugg || manualSuggestions.length === 0) return;

        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setActiveSuggIdx(prev => (prev + 1) % manualSuggestions.length);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setActiveSuggIdx(prev => (prev - 1 + manualSuggestions.length) % manualSuggestions.length);
        } else if (e.key === 'Enter') {
          if (activeSuggIdx >= 0 && activeSuggIdx < manualSuggestions.length) {
            e.preventDefault();
            selectCustomerSugg(manualSuggestions[activeSuggIdx]);
          }
        }
      };

      const selectCustomerSugg = (cust) => {
        setManualPhone(cust.phone);
        setManualName(cust.name);
        setManualAddress(cust.address);
        setManualRouteArea(cust.area);
        setManualStartingEmpties(cust.emptyGallons || 0);
        setOrderProdId(cust.preferredProductId || products[0]?.id || 'prod-19l');
        setShowManualSugg(false);
        setManualSuggestions([]);
        setDispatchRouteSuggestions([]);
        setActiveSuggIdx(-1);
      };

      const handleDispatchRouteAreaChange = (val) => {
        setManualRouteArea(val);
        if (!val.trim()) {
          setDispatchRouteSuggestions([]);
          return;
        }
        const uniqueAreas = [...new Set(customers.map(c => c.area))];
        const matched = uniqueAreas.filter(area => 
          area.toLowerCase().includes(val.toLowerCase())
        );
        setDispatchRouteSuggestions(matched);
      };

      const handleCreateManualOrder = (e) => {
        e.preventDefault();
        let standardMatch = customers.find(c => 
          c.phone.trim() === manualPhone.trim() || 
          c.name.trim().toLowerCase() === manualPhone.trim().toLowerCase() ||
          c.name.trim().toLowerCase() === manualName.trim().toLowerCase()
        );
        const finalManualName = (manualName.trim() || standardMatch?.name || '').trim();
        if (!manualPhone.trim() || !finalManualName || !manualAddress.trim()) {
          triggerToast("Please complete required details!", "error");
          return;
        }

        const assignedRider = activeRiders.find(rider => rider.id === manualRiderId) || null;
        if (!hasStock([{ id:orderProdId, qty:(Number(orderQty)||0)+(Number(orderFreeQty)||0) }])) return;

        let finalCustId = '';

        if (standardMatch) {
          finalCustId = standardMatch.id;
          setCustomers(prev => prev.map(c => {
            if (c.id === standardMatch.id) {
              return {
                ...c,
                address: manualAddress.trim(),
                area: manualRouteArea.trim() || c.area,
                preferredProductId: orderProdId
              };
            }
            return c;
          }));
        } else {
          finalCustId = createSequenceId('CUS', customers);
          const stamp = new Date().toISOString();
          const newCust = {
            id: finalCustId,
            name: finalManualName,
            phone: manualPhone.trim(),
            address: manualAddress.trim(),
            area: manualRouteArea.trim() || 'General Route',
            emptyGallons: Number(manualStartingEmpties) || 0,
            creditBalance: 0,
            preferredProductId: orderProdId,
            activeStatus: true,
            date: checkinDate,
            createdAt: stamp,
            updatedAt: stamp,
            deviceId: getCloudDeviceId(),
            syncStatus: 'pending',
            deleted: false
          };
          setCustomers(prev => [...prev, newCust]);
        }

        const genInvoiceId = formatInvoiceId(invoiceCounter);
        const orderCreatedAt = new Date().toISOString();

        setOrders(prev => [...prev, {
          id: genInvoiceId,
          customerId: finalCustId,
          customerName: finalManualName,
          product: orderProdId,
          qty: Number(orderQty),
          paidQty:Number(orderQty),
          freeQty:Math.max(0,Number(orderFreeQty)||0),
          time: orderTime || 'Asap',
          priority: orderPriority,
          status: 'Pending',
          paymentStatus: 'Pending',
          date: checkinDate,
          createdAt: orderCreatedAt,
          saleTime: formatReceiptTime(orderCreatedAt),
          staff: currentUser.user,
          riderId: assignedRider?.id || '',
          riderName: assignedRider?.name || 'Unassigned',
          assignedAt: assignedRider ? new Date().toISOString() : null,
          invoiceNo: genInvoiceId
          ,inventoryTracked: true
        }]);

        setInvoiceCounter(prev => prev + 1);

        setManualPhone('');
        setManualName('');
        setManualAddress('');
        setManualRouteArea('General Route');
        setManualStartingEmpties(0);
        setDispatchRouteSuggestions([]);
        setOrderQty(1);
        setOrderFreeQty(0);
        setOrderTime('');
        setOrderPriority('Normal');
        setShowManualSugg(false);
        setActiveSuggIdx(-1);
        setDeliveryFilter('Pending');

        triggerToast(`Dispatch ${genInvoiceId} booked and visible in Pending Delivery Log.`, "success");
      };

      const bulkRouteCheckinTargetClients = useMemo(() => {
        const routeCustomers = customers.filter(c => (selectedCheckinRoute === 'All' || c.area === selectedCheckinRoute) && c.activeStatus);
        return routeCustomers.filter(c => {
          const isProcessed = [...orders, ...archivedOrders].some(o => o?.customerId === c.id && o?.date === checkinDate && (o?.status === 'Delivered' || o?.status === 'Cancelled'));
          return checkinStates[c.id]?.selected && !isProcessed;
        });
      }, [customers, selectedCheckinRoute, orders, archivedOrders, checkinDate, checkinStates]);

      const handleBulkRouteCheckin = () => {
        const targetClients = bulkRouteCheckinTargetClients;
        const missingRiderClients = targetClients.filter(client => {
          const config = checkinStates[client.id] || {};
          return !activeRiders.some(rider => rider.id === (config.riderId || selectedRouteRiderId));
        });

        if (missingRiderClients.length > 0) {
          triggerToast(`Select rider for: ${missingRiderClients.slice(0, 3).map(client => client.name).join(', ')}`, "error");
          return;
        }

        if (targetClients.length === 0) {
          triggerToast("No pending customers checked on this route!", "error");
          return;
        }
        const bulkStockItems = targetClients.filter(client => (checkinStates[client.id]?.paymentStatus || 'Received') !== 'Cancelled').map(client => ({ id:checkinStates[client.id]?.productId || 'prod-19l', qty:Number(checkinStates[client.id]?.qty || 1) }));
        if (!hasStock(bulkStockItems)) return;

        triggerConfirmModal(
          "Confirm Bulk Delivery Run",
          `Confirm standard delivery order checklist records for ${targetClients.length} customers?`,
          "success",
          () => {
            const addedOrders = [];
            let tempInv = invoiceCounter;
            
            const updatedCustomers = customers.map(c => {
              const config = checkinStates[c.id];
              const isProcessed = [...orders, ...archivedOrders].some(o => o?.customerId === c.id && o?.date === checkinDate && (o?.status === 'Delivered' || o?.status === 'Cancelled'));
              
              if ((selectedCheckinRoute === 'All' || c.area === selectedCheckinRoute) && c.activeStatus && config?.selected && !isProcessed) {
                const routeRider = activeRiders.find(rider => rider.id === (config.riderId || selectedRouteRiderId));
                
                const genInvoiceId = formatInvoiceId(tempInv);
                tempInv += 1;

                if (config.paymentStatus === 'Cancelled') {
                  addedOrders.push({
                    id: genInvoiceId,
                    customerId: c.id,
                    customerName: c.name,
                    product: config.productId,
                    qty: Number(config.qty),
                    time: 'Route Bulk Check-in',
                    priority: 'Normal',
                    status: 'Cancelled',
                    paymentStatus: 'Cancelled',
                    date: checkinDate,
                    staff: currentUser.user,
                    riderId: routeRider.id,
                    riderName: routeRider.name,
                    assignedAt: new Date().toISOString(),
                    invoiceNo: genInvoiceId
                  });
                  return c;
                }

                const product = products.find(p => p.id === config.productId);
                const billingValue = product ? product.retail * Number(config.qty) : 0;

                addedOrders.push({
                  id: genInvoiceId,
                  customerId: c.id,
                  customerName: c.name,
                  product: config.productId,
                  qty: Number(config.qty),
                  time: 'Route Bulk Check-in',
                  priority: 'Normal',
                  status: 'Delivered',
                  paymentStatus: config.paymentStatus === 'Online' ? 'Received' : config.paymentStatus,
                  paymentMethod: config.paymentStatus === 'Online' ? 'Online' : (config.paymentStatus === 'Received' ? 'Rider Cash' : 'Udhaar'),
                  collectionMode: config.paymentStatus === 'Online' ? 'Rider Online' : (config.paymentStatus === 'Received' ? 'Rider Cash' : 'Udhaar'),
                  date: checkinDate,
                  staff: currentUser.user,
                  riderId: routeRider.id,
                  riderName: routeRider.name,
                  assignedAt: new Date().toISOString(),
                  invoiceNo: genInvoiceId,
                  inventoryTracked: true
                });

                let additionalUdhaar = config.paymentStatus === 'Pending' ? billingValue : 0;
                let calculatedEmpties = c.emptyGallons;

                if (config.productId === 'prod-19l') {
                  const jarDifference = Number(config.qty) - Number(config.returnedEmpties);
                  calculatedEmpties += jarDifference;
                }

                return {
                  ...c,
                  emptyGallons: Math.max(0, calculatedEmpties),
                  creditBalance: c.creditBalance + additionalUdhaar
                };
              }
              return c;
            });

            setCustomers(updatedCustomers);
            setOrders(prev => [...prev, ...addedOrders]);
            setInvoiceCounter(tempInv);
            triggerToast("Bulk Daily Deliveries confirmed successfully!", "success");
          }
        );
      };

      const updateIndividualCheckinState = (customerId, field, value) => {
        setCheckinStates(prev => {
          const updatedCust = { ...prev[customerId], [field]: value };
          if (field === 'qty' && prev[customerId]?.returnedEmpties === prev[customerId]?.qty) {
            updatedCust.returnedEmpties = Number(value);
          }
          return { ...prev, [customerId]: updatedCust };
        });
      };

      const sortedRouteCustomers = useMemo(() => {
        const routeCusts = customers.filter(c => (selectedCheckinRoute === 'All' || c.area === selectedCheckinRoute) && c.activeStatus);
        
        return routeCusts.map(cust => {
          const processedInfo = processedOrdersMap[cust.id];
          return {
            ...cust,
            isProcessed: !!processedInfo,
            processedInfo
          };
        }).sort((a, b) => {
          if (a.isProcessed && !b.isProcessed) return 1;
          if (!a.isProcessed && b.isProcessed) return -1;
          return 0;
        });
      }, [customers, selectedCheckinRoute, processedOrdersMap]);

      const visibleRouteCustomers = useMemo(() => {
        if (hideCompletedRoute) {
          return sortedRouteCustomers.filter(c => !c.isProcessed);
        }
        return sortedRouteCustomers;
      }, [sortedRouteCustomers, hideCompletedRoute]);

      const routeProgressStats = useMemo(() => {
        const routeCusts = customers.filter(c => (selectedCheckinRoute === 'All' || c.area === selectedCheckinRoute) && c.activeStatus);
        const total = routeCusts.length;
        if (total === 0) return { total: 0, completed: 0, percent: 0, cash: 0, udhaar: 0 };
        
        let completedCount = 0;
        let routeCash = 0;
        let routeUdhaar = 0;

        routeCusts.forEach(c => {
          const proc = processedOrdersMap[c.id];
          if (proc) {
            completedCount++;
            const prod = products.find(p => p.id === proc.product);
            const val = prod ? prod.retail * getLinePaidQty(proc) : 0;
            if (proc.status === 'Delivered') {
              if (proc.paymentStatus === 'Received') {
                routeCash += val;
              } else if (proc.paymentStatus === 'Pending') {
                routeUdhaar += val;
              }
            }
          }
        });

        return {
          total,
          completed: completedCount,
          percent: Math.round((completedCount / total) * 100),
          cash: routeCash,
          udhaar: routeUdhaar
        };
      }, [customers, selectedCheckinRoute, processedOrdersMap, products]);

      const getWhatsAppShareLink = (customer, orderData) => {
        if (!orderData) return "#";
        const phoneClean = customer.phone.replace(/[^0-9]/g, "");
        const formattedPhone = phoneClean.startsWith("0") ? "92" + phoneClean.slice(1) : phoneClean;
        const prod = products.find(p => p.id === orderData.product);
        const currentBill = prod ? prod.retail * getLinePaidQty(orderData) : 0;
        
        const msg = "Dear *" + customer.name + "*,\n\n" +
                    "*Neer Drinking Water* has confirmed your delivery.\n\n" +
                    "*Delivery Details*:\n" +
                    "- Date: " + checkinDate + "\n" +
                    "- Invoice: " + (orderData.id || "N/A") + "\n" +
                    "- Item: " + (prod ? prod.name : 'Water Bottle') + "\n" +
                    "- Quantity: " + orderData.qty + "\n" +
                    "- Today's Bill: *Rs. " + currentBill + "* (" + (orderData.paymentStatus === 'Received' ? 'Paid Cash' : 'Added to Udhaar') + ")\n\n" +
                    "*Total Outstanding*: *Rs. " + customer.creditBalance + "*\n" +
                    "*Empty Jars Balance*: *" + customer.emptyGallons + " Jars*\n\n" +
                    "Thank you! Neer Drinking Water Management.";
                    
        return "https://api.whatsapp.com/send?phone=" + formattedPhone + "&text=" + encodeURIComponent(msg);
      };

      const getWholesaleOrderItems = (order) => {
        if (Array.isArray(order?.items) && order.items.length) return order.items;
        if (!order) return [];
        return [{
          id: order.productId,
          productId: order.productId,
          productName: order.productName,
          unit: order.unit || 'Pack',
          qty: Number(order.qty) || 0,
          paidQty: Number(order.paidQty ?? order.qty) || 0,
          freeQty: Number(order.freeQty ?? order.bonusQty ?? order.schemeFreeQty) || 0,
          rate: Number(order.rate) || 0,
          gross: Number(order.gross) || ((Number(order.qty) || 0) * (Number(order.rate) || 0))
        }];
      };
      const getDistributorOrderItems = (order) => {
        if (Array.isArray(order?.items) && order.items.length) return order.items;
        if (!order) return [];
        return [{
          id: order.productId,
          productId: order.productId,
          productName: order.productName,
          unit: order.unit || 'Pack',
          qty: Number(order.qty) || 0,
          paidQty: Number(order.paidQty ?? order.qty) || 0,
          freeQty: Number(order.freeQty ?? order.bonusQty ?? order.schemeFreeQty) || 0,
          rate: Number(order.rate) || 0,
          gross: Number(order.gross) || ((Number(order.qty) || 0) * (Number(order.rate) || 0))
        }];
      };

      const getPackUnits = (product) => {
        const explicit = Number(product?.packUnits ?? product?.packQty ?? product?.unitsPerPack);
        if (Number.isFinite(explicit) && explicit > 0) return explicit;
        const label = `${product?.id || ''} ${product?.name || ''}`.toLowerCase();
        if (label.includes('19') || label.includes('jar') || label.includes('galan') || label.includes('gallon')) return 1;
        return 12;
      };

      const getUnitCost = (product, unit = 'Pack') => {
        const singleCost = Number(product?.singleCost ?? product?.cost) || 0;
        if ((unit || 'Pack') === 'Single') return singleCost;
        const packUnits = getPackUnits(product);
        const explicitPackCost = Number(product?.packCost) || 0;
        if (explicitPackCost > 0) return explicitPackCost;
        return singleCost * packUnits;
      };

      const getWholesaleOrderCost = (order) => getWholesaleOrderItems(order).reduce((sum, item) => {
        const product = products.find(p => p.id === (item.productId || item.id));
        const deliveredQty = getLineDeliveredQty(item);
        return sum + (getUnitCost(product, item.unit || 'Pack') * deliveredQty);
      }, 0);

      const businessCalculationEngine = useMemo(() => createBusinessCalculationEngine({
        products, orders, archivedOrders, wholesaleOrders, distributorOrders, distributorPayments, payments, expenses, fixedExpenses,
        customers, distributors, riders, staff, handovers, getUnitCost, getWholesaleOrderItems, getDistributorOrderItems
      }), [products, orders, archivedOrders, wholesaleOrders, distributorOrders, distributorPayments, payments, expenses, fixedExpenses, customers, distributors, riders, staff, handovers, dataRefreshTick]);

      const staffCollectionsMap = useMemo(
        () => businessCalculationEngine.staffDayStats(riderReportDate),
        [businessCalculationEngine, riderReportDate]
      );

      const financeSummary = useMemo(() => {
        const summary = businessCalculationEngine.summarizeRange(checkinDate, checkinDate);
        return {
          grossSales:summary.grossSales,
          discount:summary.discount,
          salesRevenue:summary.netSales,
          costOfGoods:summary.totalCost,
          cashToday:summary.cashInHand,
          cashOrdersToday:summary.cashSales,
          udhaarToday:summary.creditSales,
          recoveryToday:summary.recovery,
          dailyExpAmt:summary.expenses,
          netProfit:summary.netProfit,
          handOverCashCounter:summary.cashInHand,
          onlineToday:summary.onlineSales + summary.onlineRecovery,
          cashAndBank:summary.cashAndBank,
          wholesaleToday:summary.wholesaleSales,
          distributorSales:summary.distributorSales,
          distributorRecovery:summary.distributorRecovery,
          distributorCredit:summary.distributorCredit,
          distributorOutstanding:summary.distributorOutstanding,
          totalCreditOutstanding:summary.outstandingCredit,
          deliveredOrders:summary.deliveredOrders,
          dispatchedOrders:summary.dispatchedOrders,
          pendingOrders:summary.pendingOrders
        };
      }, [businessCalculationEngine, checkinDate]);

      const currentStaffAccount = useMemo(() => {
        if (!currentUser) return null;
        return staff.find(member => member.deleted !== true && String(member.user || '').toLowerCase() === String(currentUser.user || '').toLowerCase()) || currentUser;
      }, [staff, currentUser]);
      const [moduleSettings, setModuleSettings] = useState(() => ({ ...ZAHI_DEFAULT_MODULES, ...(safeReadJSON('zahi_module_settings', {}) || {}) }));
      useEffect(() => { zahiStorage.setItem('zahi_module_settings', JSON.stringify(moduleSettings)); }, [moduleSettings]);
      const isModuleEnabled = (id) => moduleSettings[id] !== false;
      const isMasterSession = Boolean(currentUser?.master);
      currentUserRef.current = currentUser;
      const isAdminSession = useMemo(() => String(currentUser?.role || '').toLowerCase() === 'admin', [currentUser]);
      const isStaffSession = useMemo(() => Boolean(currentUser) && !isAdminSession, [currentUser, isAdminSession]);
      const hasPermission = (permission) => {
        if (!currentUser) return false;
        if (String(currentUser.role || '').toLowerCase() === 'admin') return true;
        const permissions = Array.isArray(currentStaffAccount?.permissions) ? currentStaffAccount.permissions : [];
        return permissions.includes('*') || permissions.includes(permission);
      };
      const canViewDashboardRevenue = isAdminSession || hasPermission('dashboard-revenue');
      const canViewDashboardProfit = isAdminSession || hasPermission('dashboard-profit');
      const canViewDashboardCash = isAdminSession || hasPermission('dashboard-cash');
      const dashboardUserName = String(currentUser?.user || '').toLowerCase();
      const dashboardOrderBelongsToUser = (record) => isAdminSession || [record?.staff, record?.user, record?.createdBy, record?.receivedBy, record?.cashier, record?.servedBy, record?.riderName, record?.assignedTo]
        .some(value => String(value || '').toLowerCase() === dashboardUserName);
      const dashboardTodayOrders = orders.filter(order => order.date === checkinDate && dashboardOrderBelongsToUser(order));
      const dashboardTodayWholesaleOrders = wholesaleOrders.filter(order => order.date === checkinDate && dashboardOrderBelongsToUser(order));
      const dashboardTodayRecovery = isAdminSession ? Number(financeSummary.recoveryToday || 0) : payments
        .filter(payment => payment.date === checkinDate && dashboardOrderBelongsToUser(payment))
        .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
      const SETTINGS_SUBTAB_PERMISSION = {
        company:'company-settings', modules:'settings', owner:'settings', receipt:'settings', device:'device-management', 'device-control':'device-management', firebase:'firebase-sync',
        backup:'backup', 'backup-control':'backup', recycle:'recycle-bin', notifications:'notifications', categories:'settings',
        'staff-permissions':'staff-management', 'store-settings':'settings', theme:'theme', activity:'settings'
      };
      const canOpenSettingsSubTab = (subTab) => hasPermission(SETTINGS_SUBTAB_PERMISSION[subTab] || 'settings');
      const canOpenWholesaleSubTab = (subTab) => {
        if (!currentUser) return false;
        if (String(currentUser.role || '').toLowerCase() === 'admin') return true;
        if (subTab === 'ledger') return hasPermission('payments-ledger');
        return subTab === 'register' ? hasPermission('wholesale-register') : hasPermission('wholesale-orders');
      };
      const canOpenDistributionSubTab = (subTab) => {
        if (!currentUser) return false;
        if (String(currentUser.role || '').toLowerCase() === 'admin') return true;
        if (subTab === 'master') return hasPermission('distribution-master');
        if (subTab === 'orders') return hasPermission('distribution-orders');
        if (subTab === 'recovery') return hasPermission('distribution-recovery');
        if (subTab === 'ledger') return hasPermission('distribution-ledger');
        if (subTab === 'reports') return hasPermission('distribution-reports');
        if (subTab === 'prices') return hasPermission('distribution-prices');
        return hasPermission('distribution-master');
      };
      const canOpenTab = (tab) => {
        if (tab === 'staff') return Object.keys(SETTINGS_SUBTAB_PERMISSION).some(canOpenSettingsSubTab);
        if (tab === 'danger-zone') return hasPermission('edit-records') || hasPermission('delete-records');
        if (tab === 'wholesale') return hasPermission('wholesale-register') || hasPermission('wholesale-orders');
        if (tab === 'distribution') return ['distribution-master','distribution-orders','distribution-recovery','distribution-ledger','distribution-reports','distribution-prices'].some(hasPermission);
        return hasPermission(TAB_PERMISSION_MAP[tab] || 'dashboard');
      };
      const openPermittedTab = (tab) => {
        if (!canOpenTab(tab)) {
          triggerToast('Access Denied: this module is not enabled for your staff account.', 'error');
          return false;
        }
        if (tab === 'wholesale-orders') {
          setWholesaleSubTab('orders');
          setActiveTab('wholesale');
          return true;
        }
        setActiveTab(tab);
        return true;
      };
      const canViewAllLedgerRecords = isAdminSession || hasPermission('payments-ledger');
      const canViewStaffRecord = (recordUser) => !isStaffSession || String(recordUser || '') === String(currentUser?.user || '');
      const canViewLedgerRecord = (recordUser) => canViewAllLedgerRecords || canViewStaffRecord(recordUser);

      useEffect(() => {
        if (currentUser && !canOpenTab(activeTab)) {
          const firstAllowed = ['dashboard','daily-checkin','dispatch','customers','gallon-ledger','wholesale','distribution','inventory','store','suppliers','ledger','staff-cash-handovers','expenses','reports','products','staff','danger-zone']
            .find(tab => canOpenTab(tab));
          setActiveTab(firstAllowed || 'dashboard');
        }
      }, [currentUser, currentStaffAccount, activeTab]);

      useEffect(() => {
        if (settingsSubTab === 'device') setSettingsSubTab('device-control');
        if (settingsSubTab === 'backup') setSettingsSubTab('backup-control');
      }, [settingsSubTab]);

      useEffect(() => {
        if (activeTab === 'staff' && !canOpenSettingsSubTab(settingsSubTab)) {
          const firstAllowed = Object.keys(SETTINGS_SUBTAB_PERMISSION).find(canOpenSettingsSubTab);
          if (firstAllowed) setSettingsSubTab(firstAllowed);
          else setActiveTab('dashboard');
        }
      }, [activeTab, settingsSubTab, currentStaffAccount]);

      useEffect(() => {
        if (activeTab !== 'wholesale' || canOpenWholesaleSubTab(wholesaleSubTab)) return;
        const firstAllowed = ['register','orders','ledger','reports'].find(canOpenWholesaleSubTab);
        if (firstAllowed) setWholesaleSubTab(firstAllowed);
        else setActiveTab('dashboard');
      }, [activeTab, wholesaleSubTab, currentUser, currentStaffAccount]);
      useEffect(() => {
        if (activeTab !== 'distribution' || canOpenDistributionSubTab(distributionSubTab)) return;
        const firstAllowed = ['master','orders','recovery','ledger','reports','prices'].find(canOpenDistributionSubTab);
        if (firstAllowed) setDistributionSubTab(firstAllowed);
        else setActiveTab('dashboard');
      }, [activeTab, distributionSubTab, currentUser, currentStaffAccount]);

      const totalEmptyJarsCalculated = useMemo(() => {
        return customers.reduce((sum, c) => {
          const currentVal = tempGallons[c.id] !== undefined ? tempGallons[c.id] : (c.emptyGallons || 0);
          return sum + currentVal;
        }, 0);
      }, [customers, tempGallons]);

      const filteredCustomers = useMemo(() => {
        const query = String(custSearch || '').trim().toLowerCase();
        const queryDigits = query.replace(/\D/g, '');
        return customers.filter(c => {
          const phoneDigits = String(c.phone || '').replace(/\D/g, '');
          const matchSearch = !query || String(c.name || '').toLowerCase().includes(query) ||
                              String(c.phone || '').toLowerCase().includes(query) ||
                              (queryDigits.length >= 3 && phoneDigits.includes(queryDigits)) ||
                              String(c.id || '').toLowerCase().includes(query) ||
                              String(c.area || '').toLowerCase().includes(query) ||
                              String(c.address || '').toLowerCase().includes(query);
          const matchArea = areaFilter === 'All' || c.area === areaFilter;
          return matchSearch && matchArea;
        });
      }, [customers, custSearch, areaFilter]);

      const activeDispatches = useMemo(() => {
        return orders.filter(o => {
          if (o?.isCounterSale || o?.date !== checkinDate) return false;
          if (deliveryFilter === 'All') return true;
          return o.status === deliveryFilter;
        }).sort((a, b) => String(b.assignedAt || b.id || '').localeCompare(String(a.assignedAt || a.id || '')));
      }, [orders, deliveryFilter, checkinDate]);

      const activeRiders = useMemo(() => riders.filter(rider => rider.deleted !== true && rider.active !== false), [riders]);

      const buildRiderDayStats = (date) => businessCalculationEngine.riderDayStats(date);

      const recordActivity = (action, moduleName, detail = '') => {
        const stamp = new Date().toISOString();
        setActivityLogs(prev => [...prev, {
          id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          user: currentUser?.user || loginUser || 'System',
          action,
          module: moduleName,
          detail,
          date: getLocalISODate(),
          time: formatReceiptTime(stamp),
          createdAt: stamp,
          updatedAt: stamp,
          deviceId: getCloudDeviceId(),
          syncStatus: 'pending',
          deleted: false
        }].slice(-5000));
      };

      const addNotification = (title, message, type = 'info') => {
        const stamp = new Date().toISOString();
        setNotifications(prev => [...prev, {
          id: `NOT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title,
          message,
          type,
          read: false,
          date: getLocalISODate(),
          time: formatReceiptTime(stamp),
          createdAt: stamp,
          updatedAt: stamp,
          deviceId: getCloudDeviceId(),
          syncStatus: 'pending',
          deleted: false
        }].slice(-300));
      };

      const moveToRecycleBin = (recordType, label, payload) => {
        const stamp = new Date().toISOString();
        const item = {
          id: `RECYCLE-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          recordType,
          label: label || recordType,
          payload,
          deletedBy: currentUser?.user || 'System',
          deletedAt: stamp,
          date: getLocalISODate(),
          time: formatReceiptTime(stamp),
          createdAt: stamp,
          updatedAt: stamp,
          deviceId: getCloudDeviceId(),
          syncStatus: 'pending',
          deleted: false
        };
        setRecycleBin(prev => [...prev, item].slice(-1000));
        recordActivity('Soft Delete', 'Recycle Bin', `${recordType}: ${item.label}`);
        addNotification('Moved to Recycle Bin', `${item.label} can be restored by Admin.`, 'warning');
        return item;
      };

      const restoreRecycleItem = (item) => {
        if (!item?.id) return;
        const payload = item.payload || {};
        if (item.recordType === 'customer') {
          if (payload.customer) setCustomers(prev => prev.some(row => row.id === payload.customer.id) ? prev : [...prev, payload.customer]);
          if (Array.isArray(payload.orders)) setOrders(prev => [...prev, ...payload.orders.filter(row => !prev.some(existing => existing.id === row.id))]);
          if (Array.isArray(payload.archivedOrders)) setArchivedOrders(prev => [...prev, ...payload.archivedOrders.filter(row => !prev.some(existing => existing.id === row.id))]);
          if (Array.isArray(payload.payments)) setPayments(prev => [...prev, ...payload.payments.filter(row => !prev.some(existing => existing.id === row.id))]);
        } else if (item.recordType === 'wholesale-shop') {
          if (payload.shop) setWholesaleCustomers(prev => prev.some(row => row.id === payload.shop.id) ? prev : [...prev, payload.shop]);
          if (Array.isArray(payload.orders)) setWholesaleOrders(prev => [...prev, ...payload.orders.filter(row => !prev.some(existing => existing.id === row.id))]);
        } else if (item.recordType === 'order') {
          if (payload.order) setOrders(prev => prev.some(row => row.id === payload.order.id) ? prev : [...prev, payload.order]);
        } else if (item.recordType === 'payment') {
          if (payload.payment) setPayments(prev => prev.some(row => row.id === payload.payment.id) ? prev : [...prev, payload.payment]);
        } else if (item.recordType === 'expense') {
          if (payload.expense) setExpenses(prev => prev.some(row => row.id === payload.expense.id) ? prev : [...prev, payload.expense]);
        } else if (item.recordType === 'wholesale-order') {
          if (payload.order) setWholesaleOrders(prev => prev.some(row => row.id === payload.order.id) ? prev : [...prev, payload.order]);
        } else if (item.recordType === 'bulk') {
          if (Array.isArray(payload.customers)) setCustomers(prev => [...prev, ...payload.customers.filter(row => !prev.some(existing => existing.id === row.id))]);
          if (Array.isArray(payload.orders)) setOrders(prev => [...prev, ...payload.orders.filter(row => !prev.some(existing => existing.id === row.id))]);
          if (Array.isArray(payload.archivedOrders)) setArchivedOrders(prev => [...prev, ...payload.archivedOrders.filter(row => !prev.some(existing => existing.id === row.id))]);
          if (Array.isArray(payload.payments)) setPayments(prev => [...prev, ...payload.payments.filter(row => !prev.some(existing => existing.id === row.id))]);
          if (Array.isArray(payload.wholesaleOrders)) setWholesaleOrders(prev => [...prev, ...payload.wholesaleOrders.filter(row => !prev.some(existing => existing.id === row.id || existing.invoice === row.invoice))]);
          if (Array.isArray(payload.expenses)) setExpenses(prev => [...prev, ...payload.expenses.filter(row => !prev.some(existing => existing.id === row.id))]);
          if (Array.isArray(payload.fixedExpenses)) setFixedExpenses(prev => [...prev, ...payload.fixedExpenses.filter(row => !prev.some(existing => existing.id === row.id))]);
        }
        setRecycleBin(prev => prev.filter(row => row.id !== item.id));
        recordActivity('Restore', 'Recycle Bin', item.label);
        triggerToast('Record restored successfully.', 'success');
      };

      const permanentlyDeleteRecycleItem = (item) => {
        if (currentUser?.role !== 'Admin') return triggerToast('Only Admin can permanently delete recycle-bin records.', 'error');
        const payload = item?.payload || {};
        if (payload.customer) queuePermanentDelete('customers', payload.customer, 'Admin emptied recycle bin');
        (payload.orders || []).forEach(record => queuePermanentDelete(item.recordType === 'wholesale-shop' ? 'wholesaleOrders' : 'customerOrders', record, 'Admin emptied recycle bin'));
        (payload.archivedOrders || []).forEach(record => queuePermanentDelete('archivedOrders', record, 'Admin emptied recycle bin'));
        (payload.payments || []).forEach(record => queuePermanentDelete('payments', record, 'Admin emptied recycle bin'));
        (payload.wholesaleOrders || []).forEach(record => queuePermanentDelete('wholesaleOrders', record, 'Admin emptied recycle bin'));
        (payload.expenses || []).forEach(record => queuePermanentDelete('expenses', record, 'Admin emptied recycle bin'));
        (payload.fixedExpenses || []).forEach(record => queuePermanentDelete('fixedExpenses', record, 'Admin emptied recycle bin'));
        if (payload.shop) queuePermanentDelete('wholesaleShops', payload.shop, 'Admin emptied recycle bin');
        if (payload.order) queuePermanentDelete(item.recordType === 'wholesale-order' ? 'wholesaleOrders' : 'customerOrders', payload.order, 'Admin emptied recycle bin');
        if (payload.payment) queuePermanentDelete('payments', payload.payment, 'Admin emptied recycle bin');
        if (payload.expense) queuePermanentDelete('expenses', payload.expense, 'Admin emptied recycle bin');
        queuePermanentDelete('recycleBin', item, 'Admin permanently deleted recycle-bin entry');
        setRecycleBin(prev => prev.filter(row => row.id !== item.id));
        recordActivity('Permanent Delete', 'Recycle Bin', item?.label || item?.recordType || '');
        triggerToast('Recycle-bin record permanently removed.', 'success');
      };

      const TAB_PERMISSION_MAP = {
        dashboard:'dashboard',
        'daily-checkin':'daily-route',
        'monthly-bill':'payments-ledger',
        dispatch:'dispatch-pos',
        customers:'customers',
        wholesale:'wholesale-register',
        'wholesale-orders':'wholesale-orders',
        distribution:'distribution-master',
        inventory:'inventory',
        store:'store-inventory',
        suppliers:'suppliers-purchases',
        ledger:'payments-ledger',
        'gallon-ledger':'customers',
        'staff-cash-handovers':'cash-sheet',
        expenses:'expenses',
        reports:'reports',
        products:'product-catalog',
        staff:'settings',
        'danger-zone':'edit-records',
        riders:'staff-management'
      };

      const riderDayStats = useMemo(
        () => buildRiderDayStats(riderReportDate),
        [riders, orders, archivedOrders, payments, expenses, handovers, products, riderReportDate]
      );

      const riderDayTotals = useMemo(() => riderDayStats.reduce((totals, row) => ({
        assigned: totals.assigned + row.assigned,
        delivered: totals.delivered + row.delivered,
        pending: totals.pending + row.pending,
        expenses: totals.expenses + row.expenses,
        expectedCash: totals.expectedCash + row.expectedCash,
        receivedCash: totals.receivedCash + (row.receivedCash ?? 0),
        onlineAmount: totals.onlineAmount + (row.onlineAmount || 0),
        creditAmount: totals.creditAmount + (row.creditAmount || 0)
      }), { assigned: 0, delivered: 0, pending: 0, expenses: 0, expectedCash: 0, receivedCash: 0, onlineAmount: 0, creditAmount: 0 }), [riderDayStats]);

      const reportsAuditTrail = useMemo(() => {
        let list = [];
        const centralSummary = businessCalculationEngine.summarizeRange(appliedReportStart, appliedReportEnd);

        const handleProcessReport = (o) => {
          if (o.status === 'Delivered' && o.date >= appliedReportStart && o.date <= appliedReportEnd) {
            const metrics = businessCalculationEngine.regularMetrics(o);
            if (o.isCounterSale && o.totalBill) {
              if (reportFilterType === 'All' || reportFilterType === 'Sales') {
                list.push({
                  date: o.date,
                  type: 'Counter POS Sale',
                  desc: `POS Retail Checkout [${o.id}] - Items: ${o.fullCart ? o.fullCart.map(i => `${i.qty}x ${i.name}`).join(', ') : 'Water Sales'}`,
                  cashIn: metrics.netSales,
                  cashOut: metrics.totalCost
                });
              }
              if (reportFilterType === 'Online' && isOnlineLikeMethod(o.paymentMethod || o.collectionMode)) {
                list.push({ date: o.date, type: 'Online Payment', desc: `Counter invoice ${o.id} - ${o.customerName || 'Walk-in Customer'}`, cashIn: metrics.onlinePaid, cashOut: 0 });
              }
            } else {
              const product = products.find(p => p.id === o.product);

              if (reportFilterType === 'All' || reportFilterType === 'Sales') {
                list.push({
                  date: o.date,
                  type: 'Sales Supply',
                  desc: `Delivered ${o.qty}x ${product ? product.name : o.product} to ${o.customerName}`,
                  cashIn: metrics.netSales,
                  cashOut: metrics.totalCost
                });
              }
              if (reportFilterType === 'Online' && isOnlineLikeMethod(o.paymentMethod || o.collectionMode)) {
                list.push({ date: o.date, type: 'Online Payment', desc: `Delivery order ${o.id} - ${o.customerName}`, cashIn: metrics.onlinePaid, cashOut: 0 });
              }
            }
          }
        };

        orders.forEach(handleProcessReport);
        archivedOrders.forEach(handleProcessReport);

        wholesaleOrders.filter(o => ['Delivered','Partial'].includes(o.status) && o.date >= appliedReportStart && o.date <= appliedReportEnd).forEach(o => {
          const metrics = businessCalculationEngine.wholesaleMetrics(o);
          if (reportFilterType === 'All' || reportFilterType === 'Sales' || reportFilterType === 'Wholesale') {
            list.push({
              date: o.date,
              type: 'Wholesale Sale',
              desc: `${o.invoice} - ${o.shopName} - ${getWholesaleOrderItems(o).map(i => `${i.qty} ${i.unit || 'Pack'} ${i.productName || products.find(p => p.id === (i.productId || i.id))?.name || 'Product'}`).join(', ')}  -  ${o.paymentMethod || o.collectionMode || 'Credit'}`,
              cashIn: metrics.netSales,
              cashOut: metrics.totalCost
            });
          }
          if (reportFilterType === 'Online') {
            const onlinePaid = (Array.isArray(o.paymentHistory) ? o.paymentHistory : [])
              .filter(p => isOnlineLikeMethod(p.method))
              .reduce((sum,p)=>sum+(Number(p.amount)||0),0);
            if (onlinePaid > 0 || isOnlineLikeMethod(o.paymentMethod || o.collectionMode)) {
              list.push({ date: o.date, type: 'Online Payment', desc: `${o.invoice} - ${o.shopName} - Wholesale online payment`, cashIn: onlinePaid || Number(o.paid || 0), cashOut: 0 });
            }
          }
        });

        payments.forEach(p => {
          if (p.date >= appliedReportStart && p.date <= appliedReportEnd) {
            if (reportFilterType === 'All' || reportFilterType === 'Recovery') {
              list.push({
                date: p.date,
                type: 'Recovery Payment',
                desc: `Dues collection from ${p.customerName} - ${p.notes}`,
                cashIn: p.amount,
                cashOut: 0
              });
            }
            if (reportFilterType === 'Online' && isOnlineLikeMethod(p.paymentMethod || p.collectionMode)) {
              list.push({ date: p.date, type: 'Online Payment', desc: `Recovery from ${p.customerName} - ${p.notes || p.id}`, cashIn: p.amount, cashOut: 0 });
            }
          }
        });

        expenses.forEach(e => {
          if (e.date >= appliedReportStart && e.date <= appliedReportEnd) {
            if (reportFilterType === 'All' || reportFilterType === 'Expenses') {
              list.push({
                date: e.date,
                type: 'Daily Plant Spend',
                desc: `[${e.category}] ${e.desc}  -  Paid by ${e.spentByName || e.staffUser || e.riderName || 'Unassigned'}`,
                cashIn: 0,
                cashOut: e.amount
              });
            }
          }
        });

        fixedExpenses.forEach(fe => {
          if (fe.date >= appliedReportStart && fe.date <= appliedReportEnd) {
            if (reportFilterType === 'All' || reportFilterType === 'FixedOverhead') {
              list.push({
                date: fe.date,
                type: 'Monthly Bill Overhead',
                desc: `[${fe.category}] Billing period: ${fe.month}`,
                cashIn: 0,
                cashOut: fe.amount
              });
            }
          }
        });

        list.sort((a, b) => b.date.localeCompare(a.date));
        return {
          list,
          revenueSum:centralSummary.netSales,
          grossSalesSum:centralSummary.grossSales,
          discountSum:centralSummary.discount,
          costSum:centralSummary.totalCost,
          expenseSum:centralSummary.expenses,
          netProfitSum:centralSummary.netProfit
        };
      }, [orders, archivedOrders, payments, expenses, fixedExpenses, products, wholesaleOrders, appliedReportStart, appliedReportEnd, reportFilterType, businessCalculationEngine]);

      const closingPaymentSummary = useMemo(() => {
        const summary = businessCalculationEngine.summarizeRange(appliedReportStart, appliedReportEnd);
        return { cash:summary.cashInHand, online:summary.onlineSales + summary.onlineRecovery };
      }, [businessCalculationEngine, appliedReportStart, appliedReportEnd]);

      // Searches both active and archived orders matching search parameters
      const allInvoicesFiltered = useMemo(() => {
        const wholesaleInvoiceCopies = wholesaleOrders.map(order => ({
          ...order,
          id:order.invoice || order.id,
          customerName:order.shopName || 'Wholesale Shop',
          customerPhone:wholesaleCustomers.find(shop => shop.id === order.shopId)?.mobile || '',
          customerType:'Wholesale Shop',
          isWholesale:true,
          totalBill:Number(order.total) || 0,
          items:getWholesaleOrderItems(order).map(item => ({
            name:`${item.productName || products.find(product => product.id === (item.productId || item.id))?.name || 'Product'} (${item.unit || 'Pack'})${getSchemeFreeQty(item)>0?` - Free ${getSchemeFreeQty(item)}`:''}`,
            qty:getSchemeFreeQty(item)>0?`${getLinePaidQty(item)}+${getSchemeFreeQty(item)}F`:getLinePaidQty(item),
            rate:Number(item.rate)||0,
            amount:Number(item.gross) || getLineRevenue(item,item.rate)
          })),
          subtotal:Number(order.gross) || Number(order.total) || 0,
          paidAmount:Number(order.paidAmount ?? order.paid) || 0,
          paymentStatusLabel:order.paymentStatus === 'Paid' ? 'PAID' : order.paymentStatus === 'Partially Paid' ? 'PARTIAL' : 'UNPAID',
          staff:order.user || order.staff || 'Admin'
        }));
        const list = [...orders, ...archivedOrders, ...wholesaleInvoiceCopies];
        return list.filter(o => {
          const matchStr = String(reprintSearchQuery || '').toLowerCase();
          return (
            [o?.id,o?.invoice,o?.invoiceNo,o?.customerName,o?.customerPhone,o?.date].some(value => String(value || '').toLowerCase().includes(matchStr))
          );
        });
      }, [orders, archivedOrders, wholesaleOrders, wholesaleCustomers, products, reprintSearchQuery]);

      const adminDateRecords = useMemo(() => {
        const normalize = (value) => String(value || '').toLowerCase();
        const query = normalize(adminRecordSearch);
        const records = [];
        const addRecord = (record) => {
          if (!record || String(record.date || '') !== adminRecordDate) return;
          if (adminRecordType !== 'All' && record.group !== adminRecordType) return;
          if (query && ![record.id, record.title, record.detail, record.group].some(value => normalize(value).includes(query))) return;
          records.push({ ...record, amount: Number(record.amount) || 0 });
        };
        orders.forEach(o => addRecord({ key: `active-order:${String(o?.id || '')}`, recordType: 'active-order', group: 'Orders', id: o?.id || 'N/A', date: o?.date, title: o?.customerName || 'Counter Sale', detail: `${o?.status || 'Pending'}  -  ${o?.paymentStatus || 'Pending'}`, amount: o?.totalBill }));
        archivedOrders.forEach(o => addRecord({ key: `archived-order:${String(o?.id || '')}`, recordType: 'archived-order', group: 'Archived', id: o?.id || 'N/A', date: o?.date, title: o?.customerName || 'Counter Sale', detail: `${o?.status || 'Archived'}  -  ${o?.paymentStatus || 'Pending'}`, amount: o?.totalBill }));
        wholesaleOrders.forEach(o => addRecord({ key: `wholesale-order:${String(o?.id || o?.invoice || '')}`, recordType: 'wholesale-order', group: 'Wholesale', id: o?.invoice || o?.id || 'N/A', date: o?.date, title: o?.shopName || 'Wholesale Order', detail: `${o?.status || 'Pending'} - ${o?.paymentMethod || o?.collectionMode || 'Credit'} - ${getWholesaleOrderItems(o).length} item(s)`, amount: o?.total }));
        payments.forEach(p => addRecord({ key: `payment:${String(p?.id || '')}`, recordType: 'payment', group: 'Payments', id: p?.id || 'N/A', date: p?.date, title: p?.customerName || 'Customer Payment', detail: `${p?.notes || 'Recovery payment'}  -  ${p?.collectionMode || (p?.riderId ? `Rider Cash - ${p?.riderName || 'Rider'}` : 'Counter Cash')}`, amount: p?.amount }));
        expenses.forEach(e => addRecord({ key: `expense:${String(e?.id || '')}`, recordType: 'expense', group: 'Expenses', id: e?.id || 'N/A', date: e?.date, title: e?.category || 'Daily Expense', detail: `${e?.desc || 'Expense entry'}  -  ${e?.spentByName || e?.staffUser || e?.riderName || 'Unassigned'}`, amount: e?.amount }));
        fixedExpenses.forEach(fe => addRecord({ key: `fixed-expense:${String(fe?.id || '')}`, recordType: 'fixed-expense', group: 'Fixed Expenses', id: fe?.id || 'N/A', date: fe?.date, title: fe?.category || 'Fixed Expense', detail: fe?.month || 'Monthly overhead', amount: fe?.amount }));
        return records;
      }, [orders, archivedOrders, wholesaleOrders, payments, expenses, fixedExpenses, adminRecordDate, adminRecordType, adminRecordSearch]);

      const shiftAdminRecordDate = (days) => {
        const next = new Date(`${adminRecordDate}T12:00:00`);
        next.setDate(next.getDate() + days);
        setAdminRecordDate(next.toISOString().split('T')[0]);
        setAdminSelectedRecords({});
      };

      const customerStatementLogs = useMemo(() => {
        if (!ledgerLookupId) return [];
        const logs = [];

        const processCustOrder = (o) => {
          if (o?.customerId === ledgerLookupId && o?.status === 'Delivered') {
            const total = Number(o.totalBill) || (Number(products.find(p => p.id === o.product)?.retail || 0) * Number(o.qty || 0));
            const paid = Number(o.paidAmount ?? o.cashReceived ?? (o.paymentStatus === 'Received' ? total : 0)) || 0;
            const previous = Number(o.previousBalance || 0);
            const balance = Number(o.newBalance ?? calcLedgerBalance(previous, total, paid));
            const details = o.fullCart ? o.fullCart.map(item => `${item.qty}x ${item.name}`).join(', ') : `${o.qty || 1}x ${products.find(p => p.id === o.product)?.name || o.product || 'Product'}`;
            logs.push({
              date: o.date,
              type: 'Invoice',
              detail: `${o.id || o.invoiceNo} - ${details} | Prev ${formatLedgerBalance(previous)} | Bill Rs. ${total.toLocaleString()} | Paid Rs. ${paid.toLocaleString()} | Balance ${formatLedgerBalance(balance)}`,
              debit: total,
              credit: paid,
              balance,
              paymentMode: o.collectionMode || o.paymentMethod || 'Credit Account'
            });
          }
        };

        orders.forEach(processCustOrder);
        archivedOrders.forEach(processCustOrder);

        payments.forEach(p => {
          if (p?.customerId === ledgerLookupId) {
            logs.push({
              date: p.date,
              type: 'Recovery Payment',
              detail: `${p.id} - Payment Received: ${p.notes || 'Recovery'} | Prev ${formatLedgerBalance(p.previousBalance || 0)} | Paid Rs. ${Number(p.amount || 0).toLocaleString()} | Balance ${formatLedgerBalance(p.newBalance || 0)}`,
              debit: 0,
              credit: p.amount,
              balance: Number(p.newBalance || 0),
              paymentMode: p.collectionMode || p.paymentMethod || 'Counter Cash'
            });
          }
        });

        logs.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
        return logs;
      }, [orders, archivedOrders, payments, products, ledgerLookupId]);
      const visibleWholesaleOrders = useMemo(() => (
        wholesaleOrders.filter(order => canViewLedgerRecord(order.user || order.staff))
      ), [wholesaleOrders, isStaffSession, currentUser?.user, currentStaffAccount]);

      const visiblePayments = useMemo(() => (
        payments.filter(payment => canViewLedgerRecord(payment.staff || payment.user))
      ), [payments, isStaffSession, currentUser?.user, currentStaffAccount]);

      const combinedPaymentLedger = useMemo(() => {
        const normal = visiblePayments.map(p => ({
          id:p.id,
          date:p.date,
          type:'Regular Recovery',
          account:p.customerName,
          detail:p.notes || 'Customer payment',
          method:p.collectionMode || p.paymentMethod || 'Counter Cash',
          debit:0,
          credit:Number(p.amount)||0,
          balance:Number(p.newBalance ?? 0),
          sortStamp:p.createdAt || getSortStamp(p.date, p.time),
          time:p.createdAt ? formatReceiptTime(p.createdAt) : (p.time || '')
        }));
        const wholesaleInvoices = visibleWholesaleOrders.map(o => ({
          id:o.invoice || o.id,
          date:o.date,
          type:'Wholesale Invoice',
          account:o.shopName,
          detail:getWholesaleOrderItems(o).map(item => `${item.qty} ${item.unit || 'Pack'} ${item.productName || products.find(p => p.id === (item.productId || item.id))?.name || 'Product'}`).join(', '),
          method:o.paymentMethod || o.collectionMode || 'Credit',
          debit:Number(o.total)||0,
          credit:0,
          balance:Number(o.newBalance ?? o.remaining ?? 0),
          sortStamp:o.createdAt || getSortStamp(o.date, o.saleTime),
          time:o.createdAt ? formatReceiptTime(o.createdAt) : (o.saleTime || ''),
          status:o.status
        }));
        const wholesalePayments = visibleWholesaleOrders.flatMap(o => {
          const history = Array.isArray(o.paymentHistory) ? o.paymentHistory : [];
          return history.filter(p => canViewLedgerRecord(p.user || o.user || o.staff)).map((p, index) => ({
            id:p.id || `${o.invoice || o.id}-PAY-${index}`,
            date:p.date || o.date,
            type:'Wholesale Recovery',
            account:o.shopName,
            detail:`${o.invoice || o.id} payment received${p.note ? ` - ${p.note}` : ''}`,
            method:p.method || o.paymentMethod || o.collectionMode || 'Counter Cash',
            debit:0,
            credit:Number(p.amount)||0,
            balance:Number(p.accountBalanceAfter ?? p.remainingAfter ?? o.newBalance ?? o.remaining ?? 0),
            sortStamp:p.createdAt || getSortStamp(p.date || o.date, p.time || o.createdAt),
            time:p.createdAt ? formatReceiptTime(p.createdAt) : (p.time || ''),
            status:o.paymentStatus
          }));
        });
        return [...normal, ...wholesaleInvoices, ...wholesalePayments].sort((a,b) => String(b.sortStamp || b.date || '').localeCompare(String(a.sortStamp || a.date || '')));
      }, [visiblePayments, visibleWholesaleOrders, products, isStaffSession, currentUser?.user, currentStaffAccount]);

      const wholesaleOutstandingByShop = useMemo(() => {
        return wholesaleCustomers.map(shop => {
          const openOrders = visibleWholesaleOrders
            .filter(order => order.shopId === shop.id && order.status !== 'Cancelled' && Number(order.remaining) > 0)
            .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.invoice || a.id || '').localeCompare(String(b.invoice || b.id || '')));
          const due = openOrders.reduce((sum, order) => sum + (Number(order.remaining) || 0), 0);
          return { shop, openOrders, due };
        }).filter(row => row.due > 0);
      }, [wholesaleCustomers, visibleWholesaleOrders]);

      const selectedWholesaleDue = useMemo(() => {
        return wholesaleOutstandingByShop.find(row => row.shop.id === wholesalePayShopId) || null;
      }, [wholesaleOutstandingByShop, wholesalePayShopId]);

      const wholesaleShopStatementLogs = useMemo(() => {
        if (!wholesaleLedgerShopId) return [];
        const logs = [];
        visibleWholesaleOrders
          .filter(order => order.shopId === wholesaleLedgerShopId && order.status !== 'Cancelled')
          .forEach(order => {
            logs.push({
              id: `${order.invoice || order.id}-INV`,
              date: order.date,
              type: 'Invoice / Udhaar',
              detail: `${order.invoice || order.id} - ${getWholesaleOrderItems(order).map(item => `${item.qty} ${item.unit || 'Pack'} ${item.productName || products.find(p => p.id === (item.productId || item.id))?.name || 'Product'}`).join(', ')} | Prev ${formatLedgerBalance(order.previousBalance || 0)} | Bill Rs. ${Number(order.total || 0).toLocaleString()} | Paid Rs. ${Number(order.paid || 0).toLocaleString()} | Balance ${formatLedgerBalance(order.newBalance ?? order.remaining ?? 0)}`,
              method: order.paymentMethod || order.collectionMode || 'Credit',
              debit: Number(order.total) || 0,
              credit: 0,
              balance: Number(order.newBalance ?? order.remaining ?? 0) || 0,
              time: order.createdAt ? formatReceiptTime(order.createdAt) : (order.saleTime || ''),
              sortStamp: order.createdAt || getSortStamp(order.date, order.saleTime)
            });
            (Array.isArray(order.paymentHistory) ? order.paymentHistory : []).forEach((payment, index) => {
              logs.push({
                id: payment.id || `${order.invoice || order.id}-PAY-${index}`,
                date: payment.date || order.date,
                type: 'Recovery Received',
              detail: `${order.invoice || order.id} payment${payment.note ? ` - ${payment.note}` : ''} | Prev ${formatLedgerBalance(payment.accountPreviousBalance || 0)} | Paid Rs. ${Number(payment.amount || 0).toLocaleString()} | Balance ${formatLedgerBalance(payment.accountBalanceAfter ?? payment.remainingAfter ?? 0)}`,
                method: payment.method || 'Counter Cash',
                debit: 0,
                credit: Number(payment.amount) || 0,
                balance: Number(payment.accountBalanceAfter ?? payment.remainingAfter ?? order.remaining ?? 0),
                time: payment.createdAt ? formatReceiptTime(payment.createdAt) : (payment.time || ''),
                sortStamp: payment.createdAt || getSortStamp(payment.date || order.date, payment.time || order.createdAt)
              });
            });
          });
        return logs.sort((a, b) => String(b.sortStamp || b.date || '').localeCompare(String(a.sortStamp || a.date || '')) || String(b.id || '').localeCompare(String(a.id || '')));
      }, [wholesaleLedgerShopId, visibleWholesaleOrders, products]);

      const renderWholesaleLedgerStatementTable = (rows = [], emptyText = 'Select a wholesale shop to view its ledger.') => (
        <div className="overflow-x-auto max-h-[560px] border rounded-xl bg-white print:max-h-none print:overflow-visible">
          <table className={`min-w-[980px] w-full text-xs text-left table-fixed ${compactTables?'neer-compact-table':''}`}>
            <colgroup>
              <col className="w-[92px]" />
              <col className="w-[78px]" />
              <col className="w-[390px]" />
              <col className="w-[135px]" />
              <col className="w-[95px]" />
              <col className="w-[95px]" />
              <col className="w-[110px]" />
            </colgroup>
            <thead className="bg-slate-900 text-white sticky top-0 z-10 print:static">
              <tr>
                {['Date','Time','Particulars','Method','Debit','Credit','Balance'].map((h, index)=><th key={h} className={`p-3 font-black uppercase tracking-wide ${index >= 4 ? 'text-right' : 'text-left'}`}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map(row=><tr key={row.id} className="border-t align-top hover:bg-slate-50 print:hover:bg-white">
                <td className="p-3 whitespace-nowrap text-slate-700 font-semibold">{row.date || '-'}</td>
                <td className="p-3 whitespace-nowrap font-mono text-[10px] text-slate-500">{row.time || '--:--:--'}</td>
                <td className="p-3 whitespace-normal break-words leading-relaxed text-slate-800">
                  <span className="block font-black text-slate-900">{row.type}</span>
                  <span className="block mt-1">{row.detail}</span>
                </td>
                <td className="p-3 whitespace-normal break-words"><span className="inline-block bg-amber-50 text-amber-800 border border-amber-100 px-2 py-1 rounded-full text-[9px] font-black">{row.method || 'N/A'}</span></td>
                <td className="p-3 text-right whitespace-nowrap text-rose-700 font-black">{row.debit ? `Rs. ${Number(row.debit).toLocaleString()}` : '-'}</td>
                <td className="p-3 text-right whitespace-nowrap text-emerald-700 font-black">{row.credit ? `Rs. ${Number(row.credit).toLocaleString()}` : '-'}</td>
                <td className={`p-3 text-right whitespace-nowrap font-black ${Number(row.balance||0)>0?'text-rose-700':Number(row.balance||0)<0?'text-emerald-700':'text-slate-700'}`}>{formatLedgerBalance(row.balance||0)}</td>
              </tr>)}
              {rows.length===0&&<tr><td colSpan="7" className="py-12 text-center text-slate-400">{emptyText}</td></tr>}
            </tbody>
          </table>
        </div>
      );

      const handleVerifyStaffHandover = (staffUser, amount) => {
        triggerConfirmModal(
          "Verify Cash Handover",
          `Confirm you have received Rs. ${amount.toLocaleString()} from ${staffUser}?`,
          "success",
          () => {
            const handoverId = `H-${Date.now()}`;
            setHandovers(prev => [...prev, {
              id: handoverId,
              date: riderReportDate,
              staff: staffUser,
              amount: amount,
              kind: 'staff',
              timestamp: new Date().toLocaleTimeString(),
              verifiedBy: currentUser.user
            }]);
            triggerToast(`Cash Handover verified for ${staffUser}!`, "success");
          }
        );
      };

      const handleSaveProductEdit = (id) => {
        const existing = products.find(product => product.id === id);
        if (!existing) return;
        setProductMasterForm({
          ...EMPTY_PRODUCT_MASTER,
          ...existing,
          id:existing.id,
          packPrice:getUnitPrice(existing,'Pack'),
          singlePrice:getUnitPrice(existing,'Single'),
          wholesalePrice:Number(existing.wholesalePrice ?? existing.packPrice ?? existing.retail) || 0,
          dealerPrice:Number(existing.dealerPrice ?? existing.wholesalePrice ?? existing.packPrice ?? existing.retail) || 0,
          singleCost:Number(existing.singleCost ?? existing.cost) || 0,
          packUnits:getPackUnits(existing)
        });
        setEditingProductId(id);
      };

      const resetProductMasterForm = () => {
        setEditingProductId(null);
        setProductMasterForm({ ...EMPTY_PRODUCT_MASTER });
      };

      const startProductMasterEdit = (product) => {
        setEditingProductId(product.id);
        setProductMasterForm({
          ...EMPTY_PRODUCT_MASTER,
          ...product,
          id:product.id,
          packPrice:getUnitPrice(product,'Pack'),
          singlePrice:getUnitPrice(product,'Single'),
          wholesalePrice:Number(product.wholesalePrice ?? product.packPrice ?? product.retail) || 0,
          dealerPrice:Number(product.dealerPrice ?? product.wholesalePrice ?? product.packPrice ?? product.retail) || 0,
          singleCost:Number(product.singleCost ?? product.cost) || 0,
          packUnits:getPackUnits(product)
        });
      };

      const updateProductReferences = (oldKey, newKey, productName, stamp) => {
        if (!oldKey || oldKey === newKey) return;
        const updateOrder = order => ({
          ...order,
          product:order.product === oldKey ? newKey : order.product,
          productId:order.productId === oldKey ? newKey : order.productId,
          fullCart:Array.isArray(order.fullCart) ? order.fullCart.map(item => ({ ...item, id:item.id === oldKey ? newKey : item.id, productId:item.productId === oldKey ? newKey : item.productId, name:(item.id === oldKey || item.productId === oldKey) ? productName : item.name })) : order.fullCart,
          updatedAt:stamp,
          deviceId:getCloudDeviceId(),
          syncStatus:'pending'
        });
        setOrders(prev => prev.map(order => (order.product === oldKey || order.productId === oldKey || order.fullCart?.some(item => item.id === oldKey || item.productId === oldKey)) ? updateOrder(order) : order));
        setArchivedOrders(prev => prev.map(order => (order.product === oldKey || order.productId === oldKey || order.fullCart?.some(item => item.id === oldKey || item.productId === oldKey)) ? updateOrder(order) : order));
        setWholesaleOrders(prev => prev.map(order => {
          const used = order.productId === oldKey || getWholesaleOrderItems(order).some(item => item.productId === oldKey || (!item.productId && item.id === oldKey));
          if (!used) return order;
          return {
            ...order,
            productId:order.productId === oldKey ? newKey : order.productId,
            productName:order.productId === oldKey ? productName : order.productName,
            items:Array.isArray(order.items) ? order.items.map(item => ({ ...item, productId:item.productId === oldKey || (!item.productId && item.id === oldKey) ? newKey : item.productId, id:!item.productId && item.id === oldKey ? newKey : item.id, productName:item.productId === oldKey || (!item.productId && item.id === oldKey) ? productName : item.productName })) : order.items,
            updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending'
          };
        }));
        setInventoryMovements(prev => prev.map(item => item.productId === oldKey ? { ...item, productId:newKey, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending' } : item));
        setInventoryOpening(prev => {
          const next = { ...(prev || {}) };
          if (Object.prototype.hasOwnProperty.call(next, oldKey)) { next[newKey] = next[oldKey]; delete next[oldKey]; }
          if (Object.prototype.hasOwnProperty.call(next, `${oldKey}:Single`)) { next[`${newKey}:Single`] = next[`${oldKey}:Single`]; delete next[`${oldKey}:Single`]; }
          zahiStorage.setItem(`neer_inventory_opening_stamp_${newKey}`, stamp);
          zahiStorage.setItem(`neer_inventory_opening_stamp_${newKey}:Single`, stamp);
          return next;
        });
        setCounterCart(prev => prev.map(item => item.id === oldKey ? { ...item, id:newKey, name:productName } : item));
        setWholesaleCart(prev => prev.map(item => item.productId === oldKey ? { ...item, productId:newKey, productName } : item));
        setOrderProdId(prev => prev === oldKey ? newKey : prev);
        setInventoryProductId(prev => prev === oldKey ? newKey : prev);
        setInventoryLedgerProduct(prev => prev === oldKey ? newKey : prev);
        setWholesaleOrderForm(prev => prev.productId === oldKey ? { ...prev, productId:newKey } : prev);
        setCheckinStates(prev => Object.fromEntries(Object.entries(prev || {}).map(([customerId, config]) => [customerId, config?.product === oldKey || config?.productId === oldKey ? { ...config, product:config.product === oldKey ? newKey : config.product, productId:config.productId === oldKey ? newKey : config.productId } : config])));
        queuePermanentDelete('products', { id:oldKey, name:productName, updatedAt:stamp }, `Product Key changed to ${newKey}`);
      };

      const saveProductMaster = (event) => {
        event?.preventDefault?.();
        if (currentUser?.role !== 'Admin') return triggerToast('Admin permission required.', 'error');
        const key = String(productMasterForm.id || '').trim();
        const name = String(productMasterForm.name || '').trim();
        const packPrice = Number(productMasterForm.packPrice);
        if (!key || !name || !Number.isFinite(packPrice) || packPrice <= 0) return triggerToast('Product Key, name and valid price are required.', 'error');
        if (products.some(product => product.id !== editingProductId && String(product.id).toLowerCase() === key.toLowerCase())) return triggerToast('Duplicate Product Key is not allowed.', 'error');
        const stamp = new Date().toISOString();
        const existing = editingProductId ? products.find(product => product.id === editingProductId) : null;
        const nextProduct = {
          ...(existing || {}),
          ...productMasterForm,
          id:key,
          name,
          category:productMasterForm.category || 'Bottle Water',
          status:productMasterForm.status || 'Active',
          active:productMasterForm.status !== 'Inactive',
          unitType:productMasterForm.unitType || 'Pack',
          retail:packPrice,
          packPrice,
          singlePrice:Number(productMasterForm.singlePrice) || packPrice,
          wholesalePrice:Number(productMasterForm.wholesalePrice) || packPrice,
          dealerPrice:Number(productMasterForm.dealerPrice) || Number(productMasterForm.wholesalePrice) || packPrice,
          cost:Number(productMasterForm.singleCost) || 0,
          singleCost:Number(productMasterForm.singleCost) || 0,
          packUnits:Math.max(1, Number(productMasterForm.packUnits) || 1),
          minimumStock:Math.max(0, Number(productMasterForm.minimumStock) || 0),
          reorderLevel:Math.max(0, Number(productMasterForm.reorderLevel) || 0),
          tax:Math.max(0, Number(productMasterForm.tax) || 0),
          createdAt:existing?.createdAt || stamp,
          createdBy:existing?.createdBy || currentUser.user,
          updatedAt:stamp,
          updatedBy:currentUser.user,
          deviceId:getCloudDeviceId(),
          syncStatus:'pending',
          deleted:false,
          priceHistory:[...(existing?.priceHistory || []), ...(!existing || Number(existing.packPrice ?? existing.retail) !== packPrice ? [{ value:packPrice, date:stamp, user:currentUser.user }] : [])].slice(-100),
          costHistory:[...(existing?.costHistory || []), ...(!existing || Number(existing.singleCost ?? existing.cost) !== (Number(productMasterForm.singleCost)||0) ? [{ value:Number(productMasterForm.singleCost)||0, date:stamp, user:currentUser.user }] : [])].slice(-100)
        };
        if (existing && existing.id !== key) updateProductReferences(existing.id, key, name, stamp);
        setProducts(prev => existing ? prev.filter(product => product.id !== existing.id).concat(nextProduct) : [...prev, nextProduct]);
        recordActivity(existing ? 'Product updated' : 'Product created', 'Product Catalog', `${existing?.id || key}${existing && existing.id !== key ? ` -> ${key}` : ''} - ${name}`);
        resetProductMasterForm();
        triggerToast(existing ? 'Product Master updated and all links preserved.' : 'Product added to catalog.', 'success');
      };

      const getProductUsage = (productId) => ({
        inventory:Boolean(Object.prototype.hasOwnProperty.call(inventoryOpening || {}, productId) || Object.prototype.hasOwnProperty.call(inventoryOpening || {}, `${productId}:Single`) || inventoryMovements.some(item => item.productId === productId)),
        retail:[...orders, ...archivedOrders].some(order => order.product === productId || order.productId === productId || order.fullCart?.some(item => item.id === productId || item.productId === productId)),
        wholesale:wholesaleOrders.some(order => order.productId === productId || getWholesaleOrderItems(order).some(item => item.productId === productId || (!item.productId && item.id === productId)))
      });

      const duplicateProductMaster = (product) => {
        let copyKey = `${product.id}-COPY`;
        let index = 2;
        while (products.some(item => String(item.id).toLowerCase() === copyKey.toLowerCase())) copyKey = `${product.id}-COPY-${index++}`;
        const stamp = new Date().toISOString();
        const copy = { ...product, id:copyKey, name:`${product.name} Copy`, barcode:'', sku:`${product.sku || product.id}-COPY`, status:'Inactive', active:false, createdAt:stamp, updatedAt:stamp, createdBy:currentUser.user, updatedBy:currentUser.user, deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false, priceHistory:[{value:Number(product.packPrice ?? product.retail)||0,date:stamp,user:currentUser.user}], costHistory:[{value:Number(product.singleCost ?? product.cost)||0,date:stamp,user:currentUser.user}] };
        setProducts(prev => [...prev, copy]);
        recordActivity('Product duplicated', 'Product Catalog', `${product.id} -> ${copyKey}`);
        triggerToast(`Duplicate created as ${copyKey}.`, 'success');
      };

      const toggleProductMasterStatus = (product) => {
        const stamp = new Date().toISOString();
        const nextStatus = product.status === 'Inactive' || product.active === false ? 'Active' : 'Inactive';
        setProducts(prev => prev.map(item => item.id === product.id ? { ...item, status:nextStatus, active:nextStatus === 'Active', updatedAt:stamp, updatedBy:currentUser.user, deviceId:getCloudDeviceId(), syncStatus:'pending' } : item));
        recordActivity(`Product ${nextStatus === 'Active' ? 'enabled' : 'disabled'}`, 'Product Catalog', product.id);
      };

      const deleteProductMaster = (product) => {
        if (currentUser?.role !== 'Admin') return triggerToast('Only Admin can delete products.', 'error');
        const usage = getProductUsage(product.id);
        if (Object.values(usage).some(Boolean)) return triggerToast('This product is already used in transactions and cannot be deleted.', 'error');
        triggerConfirmModal('Delete Unused Product', `${product.name} (${product.id}) will be permanently deleted from every device.`, 'danger', () => {
          queuePermanentDelete('products', product, 'Admin deleted unused product');
          setProducts(prev => prev.filter(item => item.id !== product.id));
          recordActivity('Permanent Delete', 'Product Catalog', `${product.id} - unused product`);
          triggerToast('Unused product permanently deleted.', 'success');
        });
      };

      const productExportRows = () => products.map(product => ({
        productKey:product.id,
        name:product.name,
        category:product.category || 'Bottle Water',
        status:product.status || (product.active === false ? 'Inactive' : 'Active'),
        barcode:product.barcode || '',
        sku:product.sku || '',
        unitType:product.unitType || 'Pack',
        packPrice:Number(product.packPrice ?? product.retail) || 0,
        singlePrice:Number(product.singlePrice ?? product.retail) || 0,
        wholesalePrice:Number(product.wholesalePrice ?? product.packPrice ?? product.retail) || 0,
        dealerPrice:Number(product.dealerPrice ?? product.wholesalePrice ?? product.packPrice ?? product.retail) || 0,
        singleCost:Number(product.singleCost ?? product.cost) || 0,
        packUnits:getPackUnits(product),
        minimumStock:Number(product.minimumStock) || 0,
        reorderLevel:Number(product.reorderLevel) || 0,
        tax:Number(product.tax) || 0,
        notes:product.notes || '',
        createdAt:product.createdAt || '',
        updatedAt:product.updatedAt || ''
      }));

      const downloadProductFile = (filename, content, mime) => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([content], { type:mime }));
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        setTimeout(() => { URL.revokeObjectURL(link.href); link.remove(); }, 500);
      };

      const exportProductCSV = () => {
        const rows = productExportRows();
        if (!rows.length) return triggerToast('No products to export.', 'error');
        const headers = Object.keys(rows[0]);
        const csv = [headers.join(','), ...rows.map(row => headers.map(key => `"${String(row[key] ?? '').replace(/"/g,'""')}"`).join(','))].join('\r\n');
        downloadProductFile(`MU-Product-Catalog-${getLocalISODate()}.csv`, `\uFEFF${csv}`, 'text/csv;charset=utf-8');
        recordActivity('CSV Export', 'Product Catalog', `${rows.length} product(s)`);
      };

      const exportProductExcel = () => {
        const rows = productExportRows();
        if (!rows.length) return triggerToast('No products to export.', 'error');
        const headers = Object.keys(rows[0]);
        const esc = value => String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
        const html = `<html><head><meta charset="utf-8"></head><body><table border="1"><thead><tr>${headers.map(header=>`<th>${esc(header)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${headers.map(header=>`<td>${esc(row[header])}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`;
        downloadProductFile(`MU-Product-Catalog-${getLocalISODate()}.xls`, html, 'application/vnd.ms-excel;charset=utf-8');
        recordActivity('Excel Export', 'Product Catalog', `${rows.length} product(s)`);
      };

      const parseProductCSV = (text) => {
        const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim());
        const parseLine = line => {
          const values=[]; let value=''; let quoted=false;
          for (let index=0; index<line.length; index+=1) {
            const char=line[index];
            if (char==='"' && quoted && line[index+1]==='"') { value+='"'; index+=1; }
            else if (char==='"') quoted=!quoted;
            else if (char===',' && !quoted) { values.push(value.trim()); value=''; }
            else value+=char;
          }
          values.push(value.trim());
          return values;
        };
        if (lines.length < 2) return [];
        const headers=parseLine(lines[0]).map(header=>header.trim());
        return lines.slice(1).map(line=>{ const values=parseLine(line); return Object.fromEntries(headers.map((header,index)=>[header,values[index]??''])); });
      };

      const importProductFile = (file) => {
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const text = String(reader.result || '');
            let rows = [];
            if (/\.xls$|\.html?$/i.test(file.name) || /<table/i.test(text)) {
              const documentNode = new DOMParser().parseFromString(text, 'text/html');
              const tableRows = Array.from(documentNode.querySelectorAll('table tr')).map(row => Array.from(row.querySelectorAll('th,td')).map(cell => cell.textContent.trim()));
              const headers = tableRows.shift() || [];
              rows = tableRows.filter(row=>row.some(Boolean)).map(row=>Object.fromEntries(headers.map((header,index)=>[header,row[index]??''])));
            } else rows = parseProductCSV(text);
            if (!rows.length) throw new Error('No product rows found. Use the exported CSV or Excel template.');
            const stamp = new Date().toISOString();
            let imported = 0;
            setProducts(previous => {
              const map = new Map(previous.map(product => [String(product.id).toLowerCase(), product]));
              rows.forEach(row => {
                const key = String(row.productKey || row.id || row['Product Key'] || '').trim();
                const name = String(row.name || row['Label Name'] || '').trim();
                if (!key || !name) return;
                const existing = map.get(key.toLowerCase());
                const packPrice = Number(row.packPrice ?? row.retail ?? row['Pack Price']) || Number(existing?.packPrice ?? existing?.retail) || 0;
                if (packPrice <= 0) return;
                const importedProduct = {
                  ...(existing || {}), id:key, name,
                  category:row.category || existing?.category || 'Bottle Water',
                  status:row.status || existing?.status || 'Active',
                  active:String(row.status || existing?.status || 'Active').toLowerCase() !== 'inactive',
                  barcode:row.barcode || existing?.barcode || '', sku:row.sku || existing?.sku || '',
                  unitType:row.unitType || existing?.unitType || 'Pack',
                  retail:packPrice, packPrice,
                  singlePrice:Number(row.singlePrice) || Number(existing?.singlePrice) || packPrice,
                  wholesalePrice:Number(row.wholesalePrice) || Number(existing?.wholesalePrice) || packPrice,
                  dealerPrice:Number(row.dealerPrice) || Number(existing?.dealerPrice) || Number(row.wholesalePrice) || packPrice,
                  cost:Number(row.singleCost ?? row.cost) || Number(existing?.singleCost ?? existing?.cost) || 0,
                  singleCost:Number(row.singleCost ?? row.cost) || Number(existing?.singleCost ?? existing?.cost) || 0,
                  packUnits:Math.max(1,Number(row.packUnits)||Number(existing?.packUnits)||1),
                  minimumStock:Math.max(0,Number(row.minimumStock)||0), reorderLevel:Math.max(0,Number(row.reorderLevel)||0), tax:Math.max(0,Number(row.tax)||0),
                  notes:row.notes || existing?.notes || '',
                  createdAt:existing?.createdAt || row.createdAt || stamp, createdBy:existing?.createdBy || currentUser.user,
                  updatedAt:stamp, updatedBy:currentUser.user, deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false,
                  priceHistory:[...(existing?.priceHistory || []), {value:packPrice,date:stamp,user:currentUser.user}].slice(-100),
                  costHistory:[...(existing?.costHistory || []), {value:Number(row.singleCost ?? row.cost)||0,date:stamp,user:currentUser.user}].slice(-100)
                };
                map.set(key.toLowerCase(), importedProduct);
                imported += 1;
              });
              return Array.from(map.values());
            });
            if (!imported) throw new Error('No valid product row could be imported.');
            recordActivity('Catalog Import', 'Product Catalog', `${imported} product row(s) from ${file.name}`);
            triggerToast(`${imported} product row(s) imported successfully.`, 'success');
          } catch (error) {
            triggerToast(`Product import failed: ${error.message || error}`, 'error');
          } finally {
            if (productImportRef.current) productImportRef.current.value='';
          }
        };
        reader.onerror = () => triggerToast('Product import file could not be read.', 'error');
        reader.readAsText(file);
      };

      const filteredProductMaster = useMemo(() => {
        const query=String(productSearch||'').trim().toLowerCase();
        const list=products.filter(product => {
          const status=product.status || (product.active===false?'Inactive':'Active');
          return (productStatusFilter==='All'||status===productStatusFilter) && (productCategoryFilter==='All'||(product.category||'Bottle Water')===productCategoryFilter) && (!query||[product.id,product.name,product.sku,product.barcode,product.category].some(value=>String(value||'').toLowerCase().includes(query)));
        });
        const [field,direction]=productSort.split('-');
        const stockValue = product => {
          const opening=(Number(inventoryOpening?.[product.id])||0)+(Number(inventoryOpening?.[`${product.id}:Single`])||0);
          const manual=inventoryMovements.filter(item=>item.productId===product.id).reduce((sum,item)=>sum+(item.type==='Stock In'?1:-1)*(Number(item.qty)||0),0);
          return opening+manual;
        };
        return list.slice().sort((a,b)=>{
          const left=field==='stock' ? stockValue(a) : String(field==='updated'?a.updatedAt||'':field==='created'?a.createdAt||'':a.name||'').toLowerCase();
          const right=field==='stock' ? stockValue(b) : String(field==='updated'?b.updatedAt||'':field==='created'?b.createdAt||'':b.name||'').toLowerCase();
          return (left<right?-1:left>right?1:0)*(direction==='desc'?-1:1);
        });
      }, [products, productSearch, productStatusFilter, productCategoryFilter, productSort, inventoryOpening, inventoryMovements]);

      const handleRegisterStaff = async (e) => {
        e.preventDefault();
        if (staffBusy) return;
        const editingMember = editingStaffId ? staff.find(member => member.id === editingStaffId) : null;
        const staffEmail = String(staffUser || '').trim().toLowerCase();
        const isEmailUser = staffEmail.includes('@');
        if (editingMember?.master && !isMasterSession) return triggerToast('Master Admin account sirf Master khud edit kar sakta hai.', 'error');
        if (!isMasterSession && (staffRole === 'Admin' || (editingMember?.role === 'Admin' && editingMember.id !== currentUser?.id))) return triggerToast('Sirf Master Admin naya Admin bana ya badal sakta hai.', 'error');
        if (editingMember?.id === currentUser?.id && editingMember?.role === 'Admin' && staffRole !== 'Admin') return triggerToast('Apna Admin role khud kam nahi kar sakte.', 'error');
        if (!staffUser || (!staffPass && !(isEmailUser && editingMember))) {
          triggerToast("Email/username aur password likhein.", "error");
          return;
        }
        if (isEmailUser && !editingMember) {
          if (String(staffPass).length < 6) return triggerToast('Email account ka password kam az kam 6 huroof ka ho.', 'error');
          if (!zahiCloud.available() || !navigator.onLine) return triggerToast('Email account banane ke liye internet zaroori hai.', 'error');
          try {
            setStaffBusy(true);
            const created = await zahiCloud.createUserAsAdmin(staffEmail, staffPass);
            if (created.exists) triggerToast('Yeh email pehle se Firebase mein hai — purane password se login karega.', 'info');
          } catch (error) {
            setStaffBusy(false);
            return triggerToast(`Account nahi bana: ${zahiCloud.authErrorText(error)}`, 'error');
          }
          setStaffBusy(false);
        }
        const exists = staff.some(s => s.id !== editingStaffId && s.user.toLowerCase() === staffUser.toLowerCase());
        if (exists) {
          triggerToast("This username is already registered!", "error");
          return;
        }
        const stamp = new Date().toISOString();
        if (editingStaffId) {
          setStaff(prev => prev.map(member => member.id === editingStaffId ? {
            ...member,
            user: isEmailUser ? staffEmail : staffUser.trim(),
            email: isEmailUser ? staffEmail : (member.email || ''),
            pass: isEmailUser ? '' : (staffPass || member.pass),
            mobileScreens: [...staffMobileScreens],
            role: member.master ? 'Admin' : staffRole,
            enabled: staffRole === 'Admin' ? true : staffEnabled,
            permissions: staffRole === 'Admin' ? ['*'] : [...staffPermissions],
            updatedAt: stamp,
            deviceId: getCloudDeviceId(),
            syncStatus: 'pending',
            deleted: false
          } : member));
          recordActivity('Staff updated', 'Staff Management', `${staffUser}: permissions and account status updated`);
          triggerToast(`Staff profile ${staffUser} updated.`, "success");
        } else {
          setStaff(prev => [...prev, {
            id: createSequenceId('STF', prev),
            user: isEmailUser ? staffEmail : staffUser.trim(),
            email: isEmailUser ? staffEmail : '',
            pass: isEmailUser ? '' : staffPass,
            mobileScreens: [...staffMobileScreens],
            role: staffRole,
            enabled: staffRole === 'Admin' ? true : staffEnabled,
            permissions: staffRole === 'Admin' ? ['*'] : [...staffPermissions],
            createdAt: stamp,
            updatedAt: stamp,
            deviceId: getCloudDeviceId(),
            syncStatus: 'pending',
            deleted: false
          }]);
          recordActivity('Staff created', 'Staff Management', `${staffUser}: ${staffPermissions.length} permission(s)`);
          triggerToast(`Staff profile configured under ${staffUser}!`, "success");
        }
        setStaffUser('');
        setStaffPass('');
        setStaffRole('Staff');
        setStaffEnabled(true);
        setStaffPermissions(DEFAULT_STAFF_PERMISSIONS);
        setStaffMobileScreens([]);
        setEditingStaffId('');
      };

      const startEditStaff = (member) => {
        if (!hasPermission('staff-management')) return triggerToast('Access Denied: Staff Management permission required.', 'error');
        if (member.master && !isMasterSession) return triggerToast('Master Admin account protected hai.', 'error');
        if (member.role === 'Admin' && !isMasterSession && member.id !== currentUser?.id) return triggerToast('Sirf Master Admin doosre Admin ko edit kar sakta hai.', 'error');
        setStaffMobileScreens(Array.isArray(member.mobileScreens) ? member.mobileScreens : []);
        setEditingStaffId(member.id);
        setStaffUser(member.user || '');
        setStaffPass(member.pass || '');
        setStaffRole(member.role || 'Staff');
        setStaffEnabled(member.enabled !== false);
        setStaffPermissions(member.role === 'Admin' ? STAFF_PERMISSION_OPTIONS.map(option => option[0]) : (Array.isArray(member.permissions) ? member.permissions : []));
        setSettingsSubTab('staff-permissions');
      };

      const cancelEditStaff = () => {
        setEditingStaffId('');
        setStaffUser('');
        setStaffPass('');
        setStaffRole('Staff');
        setStaffEnabled(true);
        setStaffPermissions(DEFAULT_STAFF_PERMISSIONS);
      };

      const toggleStaffPermission = (permission) => {
        setStaffPermissions(prev => prev.includes(permission) ? prev.filter(item => item !== permission) : [...prev, permission]);
      };

      const toggleStaffEnabled = (member) => {
        if (member.master) return triggerToast('Master Admin ko disable nahi kiya ja sakta.', 'error');
        if (member.role === 'Admin' && !isMasterSession) return triggerToast('Sirf Master Admin, Admin ko disable kar sakta hai.', 'error');
        if (member.id === currentUser?.id) return triggerToast('Apna account khud disable nahi kar sakte.', 'error');
        const stamp = new Date().toISOString();
        setStaff(prev => prev.map(item => item.id === member.id ? { ...item, enabled:item.enabled === false, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending' } : item));
        recordActivity(member.enabled === false ? 'Staff enabled' : 'Staff disabled', 'Staff Management', member.user);
      };

      const handleDeleteStaff = (member) => {
        if (member.master) return triggerToast('Master Admin delete nahi ho sakta.', 'error');
        if (member.role === 'Admin' && !isMasterSession) return triggerToast('Sirf Master Admin, Admin ko delete kar sakta hai.', 'error');
        if (member.id === currentUser?.id) return triggerToast('Apna account khud delete nahi kar sakte.', 'error');
        triggerConfirmModal('Delete Staff Access', `${member.user} will be removed from login and active staff lists. Historical sales, payments and activity records will remain safe.`, 'danger', () => {
          const stamp = new Date().toISOString();
          queuePermanentDelete('staff', { ...member, updatedAt:stamp }, 'Admin deleted staff access');
          setStaff(prev => prev.map(item => item.id === member.id ? { ...item, enabled:false, deleted:true, deletedAt:stamp, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending' } : item));
          recordActivity('Staff deleted', 'Staff Management', `${member.user}: access removed; historical records preserved`);
          if (editingStaffId === member.id) cancelEditStaff();
          triggerToast(`Staff ${member.user} deleted. History preserved.`, 'success');
        });
      };

      const resetStoreItemForm = () => {
        setStoreItemEditingId('');
        setStoreItemForm({ name:'', category:(categorySettings?.storeCategories?.[0] || 'Bottle / Packaging'), unit:'Piece', openingStock:0, purchasePrice:0, supplierId:'', lowStockLevel:10, active:true });
      };

      const handleSaveStoreItem = (e) => {
        e.preventDefault();
        if (!storeItemForm.name.trim()) return triggerToast('Store item name is required.', 'error');
        const stamp = new Date().toISOString();
        if (storeItemEditingId) {
          setStoreItems(prev => prev.map(item => item.id === storeItemEditingId ? { ...item, ...storeItemForm, openingStock:Number(storeItemForm.openingStock)||0, purchasePrice:Number(storeItemForm.purchasePrice)||0, lowStockLevel:Number(storeItemForm.lowStockLevel)||0, updatedAt:stamp } : item));
          recordActivity('Store item edited', 'Store Inventory', storeItemForm.name);
        } else {
          setStoreItems(prev => [...prev, { id:createSequenceId('STR', prev), ...storeItemForm, openingStock:Number(storeItemForm.openingStock)||0, purchasePrice:Number(storeItemForm.purchasePrice)||0, lowStockLevel:Number(storeItemForm.lowStockLevel)||0, createdAt:stamp, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false }]);
          recordActivity('Store item added', 'Store Inventory', storeItemForm.name);
        }
        resetStoreItemForm();
        triggerToast('Store item saved successfully.', 'success');
      };

      const startEditStoreItem = (item) => {
        setStoreItemEditingId(item.id);
        setStoreItemForm({ name:item.name||'', category:item.category||'Other Material', unit:item.unit||'Piece', openingStock:Number(item.openingStock)||0, purchasePrice:Number(item.purchasePrice)||0, supplierId:item.supplierId||'', lowStockLevel:Number(item.lowStockLevel)||0, active:item.active !== false });
        setStoreSubTab('items');
      };

      const startStoreMovement = (item, type = 'Stock In / Purchase') => {
        setStoreMovementForm({ itemId:item.id, type, qty:1, unitPrice:Number(item.purchasePrice)||0, notes:'' });
        setStoreSubTab('movement');
      };

      const handleStoreMovement = (e) => {
        e.preventDefault();
        const qty = Number(storeMovementForm.qty);
        const item = storeItems.find(row => row.id === storeMovementForm.itemId);
        const isAdjustment = storeMovementForm.type === 'Manual Adjustment';
        if (!item || !Number.isFinite(qty) || (isAdjustment ? qty === 0 : qty <= 0)) return triggerToast('Select a store item and valid quantity.', 'error');
        const currentBalance = Number(storeInventorySummary[item.id]?.balance) || 0;
        if ((['Issue to Production','Damage / Wastage'].includes(storeMovementForm.type) && qty > currentBalance) || (isAdjustment && qty < 0 && Math.abs(qty) > currentBalance)) return triggerToast(`Only ${currentBalance} ${item.unit} available.`, 'error');
        const stamp = new Date().toISOString();
        setStoreMovements(prev => [...prev, {
          id:createSequenceId('STR', storeMovements),
          itemId:item.id,
          itemName:item.name,
          ...storeMovementForm,
          qty,
          adjustmentQty:isAdjustment ? qty : undefined,
          unitPrice:Number(storeMovementForm.unitPrice)||0,
          date:getLocalISODate(),
          time:formatReceiptTime(stamp),
          user:currentUser.user,
          createdAt:stamp,
          updatedAt:stamp,
          deviceId:getCloudDeviceId(),
          syncStatus:'pending',
          deleted:false
        }]);
        recordActivity('Store stock movement', 'Store Inventory', `${item.name}: ${storeMovementForm.type} ${qty} ${item.unit}`);
        setStoreMovementForm({ itemId:'', type:'Stock In / Purchase', qty:1, unitPrice:0, notes:'' });
        triggerToast(`${storeMovementForm.type} recorded for ${item.name}.`, 'success');
      };

      const resetSupplierForm = () => {
        setSupplierEditingId('');
        setSupplierForm({ name:'', contactPerson:'', mobile:'', address:'', openingBalance:0, notes:'', active:true });
      };

      const handleSaveSupplier = (e) => {
        e.preventDefault();
        if (!supplierForm.name.trim()) return triggerToast('Supplier name is required.', 'error');
        const stamp = new Date().toISOString();
        if (supplierEditingId) {
          setSuppliers(prev => prev.map(item => item.id === supplierEditingId ? { ...item, ...supplierForm, openingBalance:Number(supplierForm.openingBalance)||0, updatedAt:stamp } : item));
          recordActivity('Supplier edited', 'Suppliers', supplierForm.name);
        } else {
          setSuppliers(prev => [...prev, { id:createSequenceId('SUP', prev), ...supplierForm, openingBalance:Number(supplierForm.openingBalance)||0, createdAt:stamp, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false }]);
          recordActivity('Supplier added', 'Suppliers', supplierForm.name);
        }
        resetSupplierForm();
        triggerToast('Supplier saved successfully.', 'success');
      };

      const startEditSupplier = (supplier) => {
        setSupplierEditingId(supplier.id);
        setSupplierForm({ name:supplier.name||'', contactPerson:supplier.contactPerson||'', mobile:supplier.mobile||'', address:supplier.address||'', openingBalance:Number(supplier.openingBalance)||0, notes:supplier.notes||'', active:supplier.active !== false });
        setSupplierSubTab('register');
      };

      const startSupplierPurchase = (supplier) => {
        setPurchaseForm(prev => ({ ...prev, date:getLocalISODate(), supplierId:supplier.id, invoiceNo:'', itemId:'', qty:1, price:0, discount:0, paidAmount:0, paymentMethod:'Cash', notes:'' }));
        setSupplierSubTab('purchase');
      };

      const handleSavePurchase = (e) => {
        e.preventDefault();
        const supplier = suppliers.find(item => item.id === purchaseForm.supplierId);
        const item = storeItems.find(row => row.id === purchaseForm.itemId);
        const qty = Number(purchaseForm.qty);
        const price = Number(purchaseForm.price);
        const discount = Number(purchaseForm.discount) || 0;
        const gross = qty * price;
        const netAmount = Math.max(0, gross - discount);
        const paidAmount = Math.max(0, Math.min(Number(purchaseForm.paidAmount) || 0, netAmount));
        if (!supplier || !item || qty <= 0 || price < 0) return triggerToast('Complete supplier, store item, quantity and price.', 'error');
        const stamp = new Date().toISOString();
        const purchaseId = createSequenceId('PUR', purchases);
        const invoiceNo = purchaseForm.invoiceNo.trim() || purchaseId;
        setPurchases(prev => [...prev, { id:purchaseId, ...purchaseForm, invoiceNo, supplierName:supplier.name, itemName:item.name, qty, price, discount, gross, netAmount, paidAmount, balance:netAmount-paidAmount, user:currentUser.user, createdAt:stamp, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false }]);
        setStoreMovements(prev => [...prev, { id:createSequenceId('STR', prev), itemId:item.id, itemName:item.name, type:'Stock In / Purchase', qty, unitPrice:price, notes:`Purchase ${invoiceNo} from ${supplier.name}`, referenceId:purchaseId, date:purchaseForm.date, time:formatReceiptTime(stamp), user:currentUser.user, createdAt:stamp, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false }]);
        recordActivity('Purchase entry', 'Purchases', `${invoiceNo}: ${item.name} x ${qty}, Net Rs. ${netAmount}`);
        setPurchaseForm({ date:getLocalISODate(), invoiceNo:'', supplierId:'', itemId:'', qty:1, price:0, discount:0, paidAmount:0, paymentMethod:'Cash', notes:'' });
        triggerToast('Purchase saved and Store Inventory stock increased.', 'success');
      };

      const handleSupplierPayment = (e) => {
        e.preventDefault();
        const supplier = suppliers.find(item => item.id === supplierPaymentForm.supplierId);
        const amount = Number(supplierPaymentForm.amount);
        if (!supplier || amount <= 0) return triggerToast('Select supplier and enter a valid payment.', 'error');
        const stamp = new Date().toISOString();
        setSupplierPayments(prev => [...prev, { id:`SP-${Date.now()}`, supplierId:supplier.id, supplierName:supplier.name, amount, paymentMethod:supplierPaymentForm.paymentMethod, notes:supplierPaymentForm.notes, date:getLocalISODate(), time:formatReceiptTime(stamp), user:currentUser.user, createdAt:stamp, updatedAt:stamp }]);
        recordActivity('Supplier payment', 'Supplier Ledger', `${supplier.name}: Rs. ${amount}`);
        setSupplierPaymentForm({ supplierId:'', amount:'', paymentMethod:'Cash', notes:'' });
        triggerToast('Supplier payment posted to ledger.', 'success');
      };

      const handleChangePassword = (e) => {
        e.preventDefault();
        if (!passTargetUser || !passNewValue) {
          triggerToast("Please fill password fields!", "error");
          return;
        }
        const target = staff.find(member => member.user === passTargetUser);
        if (target?.master && !isMasterSession) return triggerToast('Master Admin password protected hai.', 'error');
        setStaff(prev => prev.map(s => {
          if (s.user === passTargetUser) return { ...s, pass: passNewValue };
          return s;
        }));
        setPassTargetUser('');
        setPassNewValue('');
        triggerToast("Account password updated!", "success");
      };

      const handleDirectBalanceOverride = (e) => {
        e.preventDefault();
        if (!directOverrideCustId) {
          triggerToast("Please pick a customer!", "error");
          return;
        }
        setCustomers(prev => prev.map(c => {
          if (c.id === directOverrideCustId) {
            return {
              ...c,
              creditBalance: Number(directOverrideCredit) >= 0 ? Number(directOverrideCredit) : c.creditBalance,
              emptyGallons: Number(directOverrideEmpties) >= 0 ? Number(directOverrideEmpties) : c.emptyGallons
            };
          }
          return c;
        }));
        setDirectOverrideCustId('');
        setDirectOverrideCredit('');
        setDirectOverrideEmpties('');
        triggerToast("Ledger counts overrode successfully!", "success");
      };

      const handleAdminDeleteItem = (type, itemId) => {
        if (!hasPermission('delete-records')) {
          triggerToast("Delete Records permission required.", "error");
          return;
        }
        const source = type === 'active-order' ? orders.find(o => o.id === itemId)
          : type === 'archived-order' ? archivedOrders.find(o => o.id === itemId)
          : type === 'wholesale-order' ? wholesaleOrders.find(o => o.id === itemId || o.invoice === itemId)
          : type === 'expense' ? expenses.find(e => e.id === itemId)
          : type === 'fixed-expense' ? fixedExpenses.find(e => e.id === itemId)
          : null;
        const cloudModule = type === 'active-order' ? 'customerOrders'
          : type === 'archived-order' ? 'archivedOrders'
          : type === 'wholesale-order' ? 'wholesaleOrders'
          : type === 'expense' ? 'expenses'
          : type === 'fixed-expense' ? 'fixedExpenses'
          : '';
        triggerConfirmModal(
          "Final Admin Delete",
          "This Admin delete is permanent, will sync to every device and cannot be restored.",
          "danger",
          () => {
            if (source && cloudModule) queuePermanentDelete(cloudModule, source, `Admin deleted ${type}`);
            if (type === 'active-order') {
              setOrders(prev => prev.filter(o => o.id !== itemId));
            } else if (type === 'archived-order') {
              setArchivedOrders(prev => prev.filter(o => o.id !== itemId));
            } else if (type === 'wholesale-order') {
              setWholesaleOrders(prev => prev.filter(o => o.id !== itemId && o.invoice !== itemId));
            } else if (type === 'expense') {
              setExpenses(prev => prev.filter(e => e.id !== itemId));
            } else if (type === 'fixed-expense') {
              setFixedExpenses(prev => prev.filter(fe => fe.id !== itemId));
            }
            recordActivity('Permanent Delete', 'Admin Control', `${type}: ${itemId}; synced final deletion`);
            triggerToast("Record permanently deleted on all synced devices.", "success");
          }
        );
      };

      const handleAdminDeletePayment = (paymentId) => {
        if (!hasPermission('delete-records')) {
          triggerToast("Delete Records permission required.", "error");
          return;
        }
        const payment = payments.find(p => p.id === paymentId);
        if (!payment) return;

        triggerConfirmModal(
          "Confirm Recovery Deletion",
          `Delete payment of Rs. ${payment.amount} for ${payment.customerName}? This will restore their dues.`,
          "danger",
          () => {
            queuePermanentDelete('payments', payment, 'Admin deleted payment');
            const stamp = new Date().toISOString();
            setCustomers(prev => prev.map(c => {
              if (c.id === payment?.customerId) {
                return { ...c, creditBalance: (Number(c.creditBalance) || 0) + (Number(payment.amount) || 0), updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending' };
              }
              return c;
                }));
            setPayments(prev => prev.filter(p => p.id !== paymentId));
            recordActivity('Permanent Delete', 'Admin Control', `Payment ${payment.customerName || paymentId} - Rs. ${payment.amount}; dues restored`);
            triggerToast("Payment permanently deleted and balance restored.", "success");
          }
        );
      };

      const handleReopenStaffHandover = (staffUser) => {
        const record = handovers.find(h => h.date === riderReportDate && h.staff === staffUser && h.kind !== 'rider');
        if (!record) return;
        triggerConfirmModal(
          "Reverse Staff Cash Verification",
          `Reopen ${staffUser}'s cash verification for ${riderReportDate}? The cash record will be available to verify again.`,
          "warning",
          () => {
            setHandovers(prev => prev.filter(item => item.id !== record.id));
            triggerToast(`Cash verification reversed for ${staffUser}.`, "info");
          }
        );
      };

      const handleRegisterRider = (e) => {
        e.preventDefault();
        const cleanName = riderName.trim();
        if (!cleanName) {
          triggerToast("Rider name is required.", "error");
          return;
        }
        if (riders.some(rider => rider.id !== editingRiderId && rider.name.toLowerCase() === cleanName.toLowerCase())) {
          triggerToast("A rider with this name already exists.", "error");
          return;
        }
        if (editingRiderId) {
          const stamp = new Date().toISOString();
          setRiders(prev => prev.map(rider => rider.id === editingRiderId ? {
            ...rider,
            name: cleanName,
            phone: riderPhone.trim(),
            vehicle: riderVehicle.trim(),
            updatedAt: stamp,
            deviceId: getCloudDeviceId(),
            syncStatus: 'pending',
            deleted: false
          } : rider));
          setEditingRiderId(null);
          setRiderName('');
          setRiderPhone('');
          setRiderVehicle('');
          triggerToast(`Rider ${cleanName} details updated.`, "success");
          return;
        }
        const stamp = new Date().toISOString();
        setRiders(prev => [...prev, {
          id: `R-${Date.now()}`,
          name: cleanName,
          phone: riderPhone.trim(),
          vehicle: riderVehicle.trim(),
          active: true,
          createdAt: stamp,
          updatedAt: stamp,
          deviceId: getCloudDeviceId(),
          syncStatus: 'pending',
          deleted: false
        }]);
        setRiderName('');
        setRiderPhone('');
        setRiderVehicle('');
        triggerToast(`Rider ${cleanName} added successfully.`, "success");
      };

      const handleStartEditRider = (rider) => {
        setEditingRiderId(rider.id);
        setRiderName(rider.name || '');
        setRiderPhone(rider.phone || '');
        setRiderVehicle(rider.vehicle || '');
      };

      const handleCancelEditRider = () => {
        setEditingRiderId(null);
        setRiderName('');
        setRiderPhone('');
        setRiderVehicle('');
      };

      const handleToggleRider = (riderId) => {
        const stamp = new Date().toISOString();
        setRiders(prev => prev.map(rider => rider.id === riderId ? { ...rider, active: rider.active === false, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending' } : rider));
      };

      const handleDeleteRider = (rider) => {
        triggerConfirmModal('Delete Rider Access', `${rider.name} will be removed from rider selection. Previous deliveries, payments and cash-sheet history will remain available.`, 'danger', () => {
          const stamp = new Date().toISOString();
          queuePermanentDelete('riders', { ...rider, updatedAt:stamp }, 'Admin deleted rider access');
          setRiders(prev => prev.map(item => item.id === rider.id ? { ...item, active:false, deleted:true, deletedAt:stamp, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending' } : item));
          recordActivity('Rider deleted', 'Rider Registry', `${rider.name}: rider removed; historical records preserved`);
          if (editingRiderId === rider.id) handleCancelEditRider();
          triggerToast(`Rider ${rider.name} deleted. History preserved.`, 'success');
        });
      };

      const handleAssignRider = (orderId, riderId) => {
        const rider = riders.find(item => item.id === riderId);
        setOrders(prev => prev.map(order => order.id === orderId ? {
          ...order,
          riderId: rider ? rider.id : '',
          riderName: rider ? rider.name : '',
          assignedAt: rider ? new Date().toISOString() : null
        } : order));
        triggerToast(rider ? `Order assigned to ${rider.name}.` : "Rider assignment cleared.", "success");
      };

      const handleVerifyRiderHandover = (riderId) => {
        const stats = riderDayStats.find(row => row.rider.id === riderId);
        if (!stats || stats.handover) return;
        const receivedCash = Number(riderCashInputs[riderId] ?? stats.expectedCash);
        if (!Number.isFinite(receivedCash) || receivedCash < 0) {
          triggerToast("Enter a valid received cash amount.", "error");
          return;
        }
        triggerConfirmModal(
          "Confirm Rider Day-End",
          `Expected Rs. ${stats.expectedCash.toLocaleString()} from ${stats.rider.name}. Confirm physical cash Rs. ${receivedCash.toLocaleString()}?`,
          "success",
          () => {
            setHandovers(prev => [...prev, {
              id: `RH-${Date.now()}`,
              kind: 'rider',
              date: riderReportDate,
              riderId: stats.rider.id,
              riderName: stats.rider.name,
              expectedCash: stats.expectedCash,
              receivedCash,
              difference: receivedCash - stats.expectedCash,
              assignedOrders: stats.assigned,
              deliveredOrders: stats.delivered,
              pendingOrders: stats.pending,
              verifiedBy: currentUser.user,
              verifiedAt: new Date().toISOString()
            }]);
            triggerToast(`Day-end confirmed for ${stats.rider.name}.`, "success");
          }
        );
      };

      const handleReopenRiderHandover = (riderId) => {
        const record = handovers.find(item => item.kind === 'rider' && item.date === riderReportDate && item.riderId === riderId);
        if (!record) return;
        triggerConfirmModal(
          "Recheck Rider Cash",
          "Reopen this rider's confirmed day-end so cash can be counted and confirmed again?",
          "danger",
          () => {
            setHandovers(prev => prev.filter(item => item.id !== record.id));
            setRiderCashInputs(prev => ({ ...prev, [riderId]: record.receivedCash }));
            triggerToast("Rider cash confirmation reopened for recheck.", "info");
          }
        );
      };

      const handleAdminBulkDeleteRecords = () => {
        if (currentUser.role !== 'Admin') {
          triggerToast("Admin permission required to delete records.", "error");
          return;
        }
        const selected = adminDateRecords.filter(record => adminSelectedRecords[record.key]);
        if (selected.length === 0) {
          triggerToast("Select at least one record to delete.", "error");
          return;
        }

        triggerConfirmModal(
          "Final Delete Selected Records",
          `${selected.length} selected record(s) from ${adminRecordDate} will be permanently deleted on every device. Payment removals will restore customer dues.`,
          "danger",
          () => {
            const selectedIds = new Set(selected.map(record => `${record.recordType}:${record.id}`));
            orders.filter(order => selectedIds.has(`active-order:${order.id}`)).forEach(order => queuePermanentDelete('customerOrders', order, 'Admin bulk delete'));
            archivedOrders.filter(order => selectedIds.has(`archived-order:${order.id}`)).forEach(order => queuePermanentDelete('archivedOrders', order, 'Admin bulk delete'));
            payments.filter(payment => selectedIds.has(`payment:${payment.id}`)).forEach(payment => queuePermanentDelete('payments', payment, 'Admin bulk delete'));
            wholesaleOrders.filter(order => selectedIds.has(`wholesale-order:${order.id}`) || selectedIds.has(`wholesale-order:${order.invoice}`)).forEach(order => queuePermanentDelete('wholesaleOrders', order, 'Admin bulk delete'));
            expenses.filter(expense => selectedIds.has(`expense:${expense.id}`)).forEach(expense => queuePermanentDelete('expenses', expense, 'Admin bulk delete'));
            fixedExpenses.filter(expense => selectedIds.has(`fixed-expense:${expense.id}`)).forEach(expense => queuePermanentDelete('fixedExpenses', expense, 'Admin bulk delete'));
            const idsByType = selected.reduce((map, record) => {
              if (!map[record.recordType]) map[record.recordType] = new Set();
              map[record.recordType].add(record.id);
              return map;
            }, {});

            const paymentIds = idsByType.payment || new Set();
            if (paymentIds.size > 0) {
              const refunds = payments.filter(payment => paymentIds.has(payment.id)).reduce((map, payment) => {
                if (!payment?.customerId) return map;
                map[payment.customerId] = (map[payment.customerId] || 0) + (Number(payment.amount) || 0);
                return map;
              }, {});
              const stamp = new Date().toISOString();
              setCustomers(prev => prev.map(customer => refunds[customer.id] ? { ...customer, creditBalance: (Number(customer.creditBalance) || 0) + refunds[customer.id], updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending' } : customer));
              setPayments(prev => prev.filter(payment => !paymentIds.has(payment.id)));
            }

            if (idsByType['active-order']) setOrders(prev => prev.filter(order => !idsByType['active-order'].has(order.id)));
            if (idsByType['archived-order']) setArchivedOrders(prev => prev.filter(order => !idsByType['archived-order'].has(order.id)));
            if (idsByType['wholesale-order']) setWholesaleOrders(prev => prev.filter(order => !idsByType['wholesale-order'].has(order.id) && !idsByType['wholesale-order'].has(order.invoice)));
            if (idsByType.expense) setExpenses(prev => prev.filter(expense => !idsByType.expense.has(expense.id)));
            if (idsByType['fixed-expense']) setFixedExpenses(prev => prev.filter(expense => !idsByType['fixed-expense'].has(expense.id)));

            setAdminSelectedRecords({});
            recordActivity('Permanent Bulk Delete', 'Admin Control', `${selected.length} record(s) from ${adminRecordDate}; synced final deletion`);
            triggerToast(`${selected.length} record(s) permanently deleted from ${adminRecordDate}.`, "success");
          }
        );
      };

      const handleAdminDeleteRecord = (record) => {
        if (!record) return;
        if (record.recordType === 'payment') {
          handleAdminDeletePayment(record.id);
          return;
        }
        handleAdminDeleteItem(record.recordType, record.id);
      };

      const openAdminEditModal = (record) => {
        if (!record || !hasPermission('edit-records')) return triggerToast('Edit Records permission required.', 'error');
        const detail = String(record.detail || '').toLowerCase();
        setAdminEditModal({
          visible:true,
          record,
          date: record.date || adminRecordDate,
          amount: String(Number(record.amount) || 0),
          status: detail.includes('cancel') ? 'Cancelled' : detail.includes('pending') ? 'Pending' : 'Delivered',
          payment: detail.includes('online') ? 'Online' : detail.includes('pending') || detail.includes('credit') || detail.includes('udhaar') ? 'Credit' : detail.includes('cancel') ? 'Cancelled' : 'Cash'
        });
      };

      const applyAdminEditModal = () => {
        const record = adminEditModal.record;
        if (!record || !hasPermission('edit-records')) return triggerToast('Edit Records permission required.', 'error');
        const dateInput = adminEditModal.date;
        const amount = Number(adminEditModal.amount);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateInput)) return triggerToast('Valid date select karein.', 'error');
        if (!Number.isFinite(amount) || amount < 0) return triggerToast('Valid amount enter karein.', 'error');
        const normalizedStatus = adminEditModal.status;
        const normalizedPay = adminEditModal.payment === 'Online' ? 'Online' : adminEditModal.payment === 'Credit' ? 'Pending' : adminEditModal.payment === 'Cancelled' ? 'Cancelled' : 'Received';
        const method = normalizedPay === 'Online' ? 'Online' : normalizedPay === 'Received' ? 'Counter Cash' : normalizedPay === 'Pending' ? 'Udhaar' : 'Cancelled';
        const editStamp = new Date().toISOString();
        const editMeta = { updatedAt: editStamp, deviceId: getCloudDeviceId(), syncStatus: 'pending', deleted: false, adminEditedAt: editStamp, adminEditedBy: currentUser.user };
        if (record.recordType === 'active-order' || record.recordType === 'archived-order') {
          const updateOrder = o => o.id===record.id ? {...o,date:dateInput,totalBill:amount,status:normalizedStatus,paymentStatus:normalizedPay,paymentMethod:method,collectionMode:method,...editMeta}:o;
          if (record.recordType === 'active-order') setOrders(prev=>prev.map(updateOrder));
          if (record.recordType === 'archived-order') setArchivedOrders(prev=>prev.map(updateOrder));
        } else if (record.recordType === 'expense') {
          setExpenses(prev=>prev.map(e=>e.id===record.id?{...e,date:dateInput,amount,...editMeta}:e));
        } else if (record.recordType === 'fixed-expense') {
          setFixedExpenses(prev=>prev.map(e=>e.id===record.id?{...e,date:dateInput,amount,...editMeta}:e));
        } else if (record.recordType === 'wholesale-order') {
          setWholesaleOrders(prev=>prev.map(o=>{
            if (!(o.id===record.id||o.invoice===record.id)) return o;
            const paid = Math.min(Number(o.paid)||0, amount);
            const previousBalance = Number(o.previousBalance)||0;
            const newBalance = calcLedgerBalance(previousBalance, amount, paid);
            return {...o,date:dateInput,total:amount,paid,paidAmount:paid,remaining:Math.max(0,amount-paid),newBalance,paymentStatus:newBalance <= 0 ? 'Paid' : paid > 0 ? 'Partially Paid' : 'Unpaid',...editMeta};
          }));
        } else if (record.recordType === 'payment') {
          setPayments(prev=>prev.map(p=>p.id===record.id?{...p,date:dateInput,amount,...editMeta}:p));
        }
        setAdminEditModal({ visible:false, record:null, date:'', amount:'', status:'Delivered', payment:'Cash' });
        recordActivity('Record edited', 'Admin Control', `${record.recordType}: ${record.id}`);
        triggerToast('Record edited successfully.', 'success');
      };

      const handleAdminEditRecord = (record) => {
        openAdminEditModal(record);
      };

      const handleAdminDeleteWholesaleOrder = (order) => {
        if (!order || currentUser.role !== 'Admin') return triggerToast('Admin permission required.', 'error');
        triggerConfirmModal(
          'Final Delete Wholesale Order',
          `${order.invoice || order.id} will be permanently deleted and removed from every synced device.`,
          'danger',
          () => {
            queuePermanentDelete('wholesaleOrders', order, 'Admin deleted wholesale order');
            setWholesaleOrders(prev => prev.filter(item => item.id !== order.id && item.invoice !== order.invoice));
            recordActivity('Permanent Delete', 'Admin Control', `Wholesale order ${order.invoice || order.id}`);
            triggerToast('Wholesale order permanently deleted.', 'success');
          }
        );
      };

      const handleAdminUpdateOrderStatus = (orderId, targetStatus, targetPaymentStatus) => {
        const allOrders = [...orders, ...archivedOrders];
        const orderToChange = allOrders.find(o => o.id === orderId);
        if (!orderToChange) return;

        const previousStatus = orderToChange.status;
        const previousPayment = orderToChange.paymentStatus;
        const customer = customers.find(c => c.id === orderToChange?.customerId);
        const product = products.find(p => p.id === orderToChange.product);
        const orderValue = product ? product.retail * orderToChange.qty : 0;

        triggerConfirmModal(
          "Confirm Status Override",
          `Change status of ${orderToChange.customerName} to ${targetStatus}?`,
          "danger",
          () => {
            let duesAdjustment = 0;
            let jarAdjustment = 0;

            if (previousStatus === 'Delivered') {
              if (previousPayment === 'Pending') duesAdjustment -= orderValue;
              if (orderToChange.product === 'prod-19l') jarAdjustment -= orderToChange.qty;
            }

            if (targetStatus === 'Delivered') {
              if (targetPaymentStatus === 'Pending') duesAdjustment += orderValue;
              if (orderToChange.product === 'prod-19l') jarAdjustment += orderToChange.qty;
            }

            if (customer) {
              setCustomers(prev => prev.map(c => {
                if (c.id === customer.id) {
                  return {
                    ...c,
                    creditBalance: Math.max(0, c.creditBalance + duesAdjustment),
                    emptyGallons: Math.max(0, c.emptyGallons + jarAdjustment)
                  };
                }
                return c;
              }));
            }

            const updateFn = (list) => list.map(o => {
              if (o.id === orderId) {
                return { ...o, status: targetStatus, paymentStatus: targetPaymentStatus };
              }
              return o;
            });

            setOrders(prev => updateFn(prev));
            setArchivedOrders(prev => updateFn(prev));
            triggerToast("Order status successfully overrode!", "success");
          }
        );
      };

      const handleFullDatabaseReset = () => {
        triggerConfirmModal(
          "PERMANENT HARD RESET",
          "Are you sure you want to clear all data and reset to initial state?",
          "danger",
          () => {
            const resetBackupStamp = new Date().toISOString();
            zahiStorage.setItem('neer_pre_factory_reset_backup', JSON.stringify({
              app:companySettings?.softwareName || 'Zahi Water Management',
              appVersion:APP_VERSION,
              backupType:'Automatic Local Backup Before Factory Reset',
              backupDate:resetBackupStamp,
              customers, orders, payments, expenses, fixedExpenses, products, staff, riders, archivedOrders, handovers,
              inventoryOpening, inventoryMovements, wholesaleCustomers, wholesaleOrders,
              storeItems, storeMovements, suppliers, purchases, supplierPayments, activityLogs, emptyJarMovements,
              companySettings, printSettings, categorySettings, devices, recycleBin, notifications,
              invoiceCounter, depositSlipCounter, checkinDate,
              pendingQueue:getPendingSyncQueue()
            }));
            zahiStorage.setItem('neer_pre_factory_reset_backup_at', resetBackupStamp);
            handleExportBackup('PreResetBackup');
            const resetModules = {
              customerOrders:orders, archivedOrders, payments, expenses, fixedExpenses, handovers,
              inventoryMovements, wholesaleOrders, storeMovements, purchases, supplierPayments, emptyJarMovements
            };
            Object.entries(resetModules).forEach(([moduleName, records]) => (Array.isArray(records) ? records : []).forEach(record => queuePermanentDelete(moduleName, record, 'Admin full database reset')));
            setOrders([]);
            setPayments([]);
            setExpenses([]);
            setFixedExpenses([]);
            setArchivedOrders([]);
            setHandovers([]);
            setStoreMovements([]);
            setPurchases([]);
            setSupplierPayments([]);
            setEmptyJarMovements([]);
            setCheckinDate(getLocalISODate());
            setCurrentUser(null);
            zahiStorage.setItem('neer_fb_pending_sync', 'true');
            triggerToast("Business data reset queued safely. Settings, devices, backups and Firebase configuration were preserved.", "success");
            setTimeout(() => window.location.reload(), 1000);
          }
        );
      };

      const buildBackupData = (backupType, backupStamp) => ({
          app:companySettings?.softwareName || 'Zahi Water Management',
          appVersion:APP_VERSION,
          backupType,
          customers, orders, payments, expenses, fixedExpenses, products, staff, riders, archivedOrders, handovers,
          inventoryOpening, inventoryMovements, wholesaleCustomers, wholesaleOrders,
          distributors, distributorOrders, distributorPayments, distributorPrices,
          storeItems, storeMovements, suppliers, purchases, supplierPayments, activityLogs, emptyJarMovements,
          companySettings, printSettings, categorySettings, devices, recycleBin, notifications,
          invoiceCounter, depositSlipCounter, checkinDate,
          firebaseSyncMetadata:{
            projectId:fbProjectId,
            authDomain:fbAuthDomain,
            onlineEnabled:isCloudOnline,
            deviceId:getCloudDeviceId(),
            lastSync:cloudLastSync,
            pendingQueue:getPendingSyncQueue()
          },
          uiSettings:{ compactTables },
          moduleSettings,
          backupDate: backupStamp
        });
      zahiBackupBuilderRef.current = buildBackupData;
      const handleExportBackup = async (requestedType = 'FullBackup') => {
        if (!hasPermission('export')) return triggerToast('Access Denied: Export permission required.', 'error');
        const backupType = typeof requestedType === 'string' ? requestedType : 'FullBackup';
        const backupStamp = new Date().toISOString();
        const backupData = buildBackupData(backupType, backupStamp);
        const datePart = backupStamp.slice(0, 10);
        if (window.zahiNative?.saveBackupAs) {
          try {
            const zipBlob = createStoredZipBlob('backup.json', JSON.stringify(backupData));
            const bytes = new Uint8Array(await zipBlob.arrayBuffer());
            const result = await window.zahiNative.saveBackupAs(`Zahi-Water-${backupType}-${datePart}-${backupStamp.slice(11,16).replace(':','')}.zip`, bytes);
            if (!result?.ok) { if (!result?.cancelled) triggerToast(`Backup save nahi hua: ${result?.error || 'unknown error'}`, 'error'); return; }
            zahiStorage.setItem('neer_last_backup_at', backupStamp);
            setLastBackupAt(backupStamp);
            recordActivity(`${backupType} exported`, 'Backup', result.path || '');
            triggerToast(`Backup save ho gaya: ${result.path}`, 'success');
          } catch (error) { triggerToast(`Backup error: ${error?.message || error}`, 'error'); }
          return;
        }
        const archiveName = `Zahi-Water-${APP_VERSION}-${backupType}-${datePart}.zip`;
        const archiveBlob = createStoredZipBlob('backup.json', JSON.stringify(backupData, null, 2));
        const archiveUrl = URL.createObjectURL(archiveBlob);
        const downloadAnchor = document.createElement('a');
        downloadAnchor.href = archiveUrl;
        downloadAnchor.download = archiveName;
        document.body.appendChild(downloadAnchor);
        downloadAnchor.click();
        downloadAnchor.remove();
        setTimeout(() => URL.revokeObjectURL(archiveUrl), 1000);
        zahiStorage.setItem('neer_last_backup_at', backupStamp);
        setLastBackupAt(backupStamp);
        recordActivity(`${backupType} exported`, 'Backup', `${archiveName} created`);
        triggerToast(`${backupType} archive created successfully.`, "success");
      };
      const downloadLegacyPreResetBackup = () => {
        if (!hasPermission('export')) return triggerToast('Access Denied: Export permission required.', 'error');
        const raw = zahiStorage.getItem(LEGACY_PRE_RESET_BACKUP_KEY);
        if (!raw) return triggerToast('No preserved pre-reset backup found on this device.', 'error');
        const stamp = (zahiStorage.getItem(LEGACY_PRE_RESET_BACKUP_AT_KEY) || new Date().toISOString()).slice(0,10);
        const blob = createStoredZipBlob('backup.json', raw);
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `Zahi-Water-${APP_VERSION}-PreResetBackup-${stamp}.zip`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        triggerToast('Preserved pre-reset backup archive created.', 'success');
      };
      const downloadLegacyReviewBackup = () => {
        if (!hasPermission('export')) return triggerToast('Access Denied: Export permission required.', 'error');
        const raw = zahiStorage.getItem(LEGACY_REVIEW_BACKUP_KEY);
        if (!raw) return triggerToast('No preserved review backup is available on this device.', 'info');
        const stamp = (zahiStorage.getItem(LEGACY_REVIEW_BACKUP_AT_KEY) || new Date().toISOString()).slice(0,10);
        const blob = createStoredZipBlob('backup.json', raw);
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `Zahi-Water-${APP_VERSION}-ReviewBackup-${stamp}.zip`;
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        triggerToast('Preserved review backup archive created.', 'success');
      };

      const handleImportBackup = (e) => {
        const fileReader = new FileReader();
        const file = e.target.files[0];
        if (!file) return;

        fileReader.onload = event => {
          try {
            const rawText = event.target.result instanceof ArrayBuffer ? extractStoredJsonFromZip(event.target.result) : event.target.result;
            const parsedData = JSON.parse(rawText);
            if (parsedData.customers && parsedData.orders) {
              triggerConfirmModal(
                "Confirm Backup Restore",
                "Do you want to overwrite your active database with this file?",
                "danger",
                () => {
                  if (parsedData.customers) setCustomers(cleanRecordArray(parsedData.customers, DEFAULT_CUSTOMERS));
                  if (parsedData.orders) setOrders(cleanRecordArray(parsedData.orders));
                  if (parsedData.payments) setPayments(cleanRecordArray(parsedData.payments));
                  if (parsedData.expenses) setExpenses(cleanRecordArray(parsedData.expenses));
                  if (parsedData.fixedExpenses) setFixedExpenses(cleanRecordArray(parsedData.fixedExpenses));
                  if (parsedData.products) setProducts(cleanRecordArray(parsedData.products, DEFAULT_PRODUCTS));
                  if (parsedData.staff) setStaff(prev => [...prev.filter(member => member?.master === true), ...cleanRecordArray(parsedData.staff, DEFAULT_STAFF).filter(member => member?.master !== true)]);
                  if (parsedData.riders) setRiders(cleanRecordArray(parsedData.riders));
                  if (parsedData.archivedOrders) setArchivedOrders(cleanRecordArray(parsedData.archivedOrders));
                  if (parsedData.handovers) setHandovers(cleanRecordArray(parsedData.handovers));
                  if (parsedData.inventoryOpening) setInventoryOpening(parsedData.inventoryOpening);
                  if (parsedData.inventoryMovements) setInventoryMovements(cleanRecordArray(parsedData.inventoryMovements));
                  if (parsedData.wholesaleCustomers) setWholesaleCustomers(cleanRecordArray(parsedData.wholesaleCustomers));
                  if (parsedData.wholesaleOrders) setWholesaleOrders(cleanRecordArray(parsedData.wholesaleOrders));
                  if (parsedData.storeItems) setStoreItems(cleanRecordArray(parsedData.storeItems));
                  if (parsedData.storeMovements) setStoreMovements(cleanRecordArray(parsedData.storeMovements));
                  if (parsedData.suppliers) setSuppliers(cleanRecordArray(parsedData.suppliers));
                  if (parsedData.purchases) setPurchases(cleanRecordArray(parsedData.purchases));
                  if (parsedData.supplierPayments) setSupplierPayments(cleanRecordArray(parsedData.supplierPayments));
                  if (parsedData.activityLogs) setActivityLogs(cleanRecordArray(parsedData.activityLogs));
                  if (parsedData.companySettings) setCompanySettings(prev => { const merged = { ...DEFAULT_COMPANY_SETTINGS, ...parsedData.companySettings, softwareName:'Zahi Water Management', softwareBrand:'Zahi Apps' }; if (/M&U/i.test(String(merged.companyName || ''))) merged.companyName = prev?.companyName || 'Neer Drinking Water'; if (/M&U/i.test(String(merged.poweredBy || ''))) merged.poweredBy = 'Powered by Zahi Apps'; return merged; });
                  if (parsedData.printSettings) setPrintSettings({ ...DEFAULT_PRINT_SETTINGS, ...parsedData.printSettings });
                  if (parsedData.categorySettings) setCategorySettings({ ...DEFAULT_CATEGORY_SETTINGS, ...parsedData.categorySettings });
                  if (parsedData.devices) setDevices(cleanRecordArray(parsedData.devices));
                  if (parsedData.recycleBin) setRecycleBin(cleanRecordArray(parsedData.recycleBin));
                  if (parsedData.notifications) setNotifications(cleanRecordArray(parsedData.notifications));
                  if (parsedData.emptyJarMovements) setEmptyJarMovements(cleanRecordArray(parsedData.emptyJarMovements));
                  if (parsedData.invoiceCounter !== undefined && parsedData.invoiceCounter !== null) setInvoiceCounter(Number(parsedData.invoiceCounter) || 0);
                  if (parsedData.depositSlipCounter !== undefined && parsedData.depositSlipCounter !== null) setDepositSlipCounter(Number(parsedData.depositSlipCounter) || 1);
                  if (parsedData.checkinDate) setCheckinDate(parsedData.checkinDate);
                  if (parsedData.uiSettings?.compactTables !== undefined) setCompactTables(Boolean(parsedData.uiSettings.compactTables));
                  recordActivity('Full backup restored', 'Backup', file.name);
                  triggerToast("Database restored successfully!", "success");
                }
              );
            } else {
              triggerToast("Invalid file structure!", "error");
            }
          } catch (err) {
            triggerToast("Failed to read file!", "error");
          }
        };
        if (String(file.name || '').toLowerCase().endsWith('.zip')) fileReader.readAsArrayBuffer(file);
        else fileReader.readAsText(file);
      };

      const zxFinishLogin = (member) => {
        resetCounterSaleDraft();
        setActiveTab('dashboard');
        setCurrentUser({ id:member.id, user: member.user, email: member.email || '', role: member.role, master: member.master === true, permissions:member.permissions || [] });
        recordActivity('Login', 'Security', `${member.user} signed in`);
        setLoginUser(''); setLoginPass(''); setLoginPass2(''); setLoginError('');
      };
      const zxResolveEmailMember = (email, allowCreateMaster, plantName) => {
        const list = safeReadArray('neer_staff', []);
        const lower = String(email || '').trim().toLowerCase();
        const member = list.find(item => item && item.deleted !== true && String(item.email || item.user || '').toLowerCase() === lower);
        if (member) return { member };
        const hasMaster = list.some(item => item && item.master === true && item.deleted !== true);
        if (hasMaster || !allowCreateMaster) return { error: hasMaster ? 'Is email ko abhi access nahi diya gaya. Master Admin se kahein ke Staff & Permissions mein yeh email add kare.' : 'Is plant ka Master Admin abhi nahi bana. "Naya Master account" se banayein.' };
        const stamp = new Date().toISOString();
        const master = { id:'MASTER', user:lower, email:lower, pass:'', role:'Admin', master:true, enabled:true, permissions:['*'], createdAt:stamp, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false };
        const cleaned = list.filter(item => item && item.id !== 'MASTER').map(item => ((item.user === 'admin' && item.pass === 'admin') || (item.user === 'staff' && item.pass === 'staff')) ? { ...item, enabled:false, deleted:true, deletedAt:stamp, updatedAt:stamp } : item);
        setStaff([master, ...cleaned]);
        if (plantName) { setCompanySettings(prev => ({ ...prev, companyName:plantName })); setPrintSettings(prev => ({ ...prev, headerLine1:plantName, headerText:plantName })); }
        return { member:master, createdMaster:true };
      };
      const handleEmailLogin = async (e, mode = 'login') => {
        e?.preventDefault?.();
        const email = String(loginUser || '').trim().toLowerCase();
        if (!email.includes('@')) return setLoginError('Email likhein (misal: name@gmail.com).');
        if (String(loginPass || '').length < 6) return setLoginError('Password kam az kam 6 huroof ka ho.');
        if (mode === 'create' && loginPass !== loginPass2) return setLoginError('Dono password match nahi kar rahe.');
        if (!zahiCloud.available()) return setLoginError('Firebase load nahi hua. App dobara kholein.');
        setLoginError('');
        const A = zahiCloud.bundle().authModule;
        try {
          setLoginBusy(mode === 'create' ? 'Account ban raha hai…' : 'Login ho raha hai…');
          if (mode === 'create') {
            try { await A.createUserWithEmailAndPassword(zahiCloud.auth(), email, loginPass); }
            catch (createError) {
              // Account already exists (e.g. an earlier attempt stopped halfway): sign in with it instead.
              if (!String(createError?.code || '').includes('email-already-in-use')) throw createError;
              await A.signInWithEmailAndPassword(zahiCloud.auth(), email, loginPass);
            }
          } else await A.signInWithEmailAndPassword(zahiCloud.auth(), email, loginPass);
          zahiStorage.setItem('neer_fb_online', 'true');
          setIsCloudOnline(true);
          setLoginBusy('Data sync ho raha hai…');
          cloudRuntimeRef.current.lastError = '';
          cloudRuntimeRef.current.nextReconnectAt = 0;
          // Another part of the app may already be connecting (it starts the moment Firebase signs in): wait for it.
          await new Promise(r => setTimeout(r, 300));
          for (let i = 0; i < 90 && cloudRuntimeRef.current.isConnecting; i += 1) await new Promise(r => setTimeout(r, 500));
          let synced = Boolean(cloudRuntimeRef.current.bootstrapDone && cloudRuntimeRef.current.db);
          if (!synced) synced = await connectFirebaseAndSync(false);
          if (!synced && !cloudRuntimeRef.current.lastError) {
            for (let i = 0; i < 90 && cloudRuntimeRef.current.isConnecting; i += 1) await new Promise(r => setTimeout(r, 500));
            synced = Boolean(cloudRuntimeRef.current.bootstrapDone && cloudRuntimeRef.current.db);
          }
          const knownMembers = safeReadArray('neer_staff', []);
          const masterKnown = knownMembers.some(item => item && item.master === true && item.deleted !== true);
          if (!synced && !masterKnown) {
            setLoginBusy('');
            await A.signOut(zahiCloud.auth());
            return setLoginError(`Login theek hai, lekin cloud data se rabta nahi hua: ${cloudRuntimeRef.current.lastError || 'internet check karein'}. Dobara Login dabayein.`);
          }
          // The very first verified user of a plant becomes its Master Admin (login or create).
          const result = zxResolveEmailMember(email, synced, setupForm.plant.trim());
          if (result.error) { await A.signOut(zahiCloud.auth()); setLoginBusy(''); return setLoginError(result.error); }
          if (result.member.enabled === false) { await A.signOut(zahiCloud.auth()); setLoginBusy(''); return setLoginError('Yeh account band (disabled) hai. Admin se rabta karein.'); }
          setLoginBusy('');
          zxFinishLogin(result.member);
          triggerToast(result.createdMaster ? 'Master Admin ban gaya. Khush aamdeed!' : `Khush aamdeed ${result.member.user}!`, 'success');
          if (result.createdMaster) setTimeout(() => connectFirebaseAndSync(false), 1500);
        } catch (error) {
          setLoginBusy('');
          const code = String(error?.code || '');
          if (mode === 'login' && (code.includes('invalid-credential') || code.includes('user-not-found') || code.includes('invalid-login'))) {
            setLoginError('Yeh email/password nahi mila. Agar is email se pehli dafa aa rahe hain to neeche "Naya account banayein" dabayein — password naya rakhein (Gmail wala password nahi).');
          } else setLoginError(zahiCloud.authErrorText(error));
        }
      };
      const handlePasswordResetEmail = async (email) => {
        try {
          const target = String(email || loginUser || '').trim().toLowerCase();
          if (!target.includes('@')) return setLoginError('Pehle apna email likhein.');
          await zahiCloud.bundle().authModule.sendPasswordResetEmail(zahiCloud.auth(), target);
          triggerToast(`${target} par password badalne ki email bhej di gayi.`, 'success');
          setLoginError('');
        } catch (error) { const msg = zahiCloud.authErrorText(error); setLoginError(msg); triggerToast(msg, 'error'); }
      };
      // Restore a saved Firebase session (app reopened) and sign the matching user in.
      useEffect(() => {
        if (!zahiCloud.available()) return undefined;
        const A = zahiCloud.bundle().authModule;
        return A.onAuthStateChanged(zahiCloud.auth(), async (fbUser) => {
          if (!fbUser) return;
          if (zahiStorage.getItem('neer_fb_online') === 'true') connectFirebaseAndSync(false);
          if (currentUserRef.current) return;
          const { member } = zxResolveEmailMember(fbUser.email, false);
          if (member && member.enabled !== false) zxFinishLogin(member);
        });
      }, []);

      const handleLogout = () => {
        triggerConfirmModal(
          "Sign Out",
          "Are you sure you want to log out?",
          "info",
          () => {
            try { if (zahiCloud.available() && zahiCloud.auth().currentUser) zahiCloud.bundle().authModule.signOut(zahiCloud.auth()); } catch (error) { /* ignore */ }
            recordActivity('Logout', 'Security', `${currentUser?.user || 'User'} signed out`);
            resetCounterSaleDraft();
            setActiveTab('daily-checkin');
            setCurrentUser(null);
            triggerToast("Logged out successfully!", "info");
          }
        );
      };

      const handleTriggerDayClose = () => {
        const dayOrders = orders.filter(o => o?.date === checkinDate);
        const unconfirmedRiders = buildRiderDayStats(checkinDate).filter(row => row.assigned > 0 && !row.handover);
        const riderWarning = unconfirmedRiders.length > 0
          ? ` Rider cash still needs verification: ${unconfirmedRiders.map(row => row.rider.name).join(', ')}. It will remain available in Staff & Rider Cash after closing.`
          : '';

        triggerConfirmModal(
          "Confirm Daily Close",
          `${dayOrders.length > 0 ? `${dayOrders.length} order(s) will move safely to history.` : 'No orders were entered; this empty day can still be closed.'}${riderWarning} Active business date will move to the next day.`,
          "success",
          () => {
            const existingKeys = new Set(archivedOrders.map(o => `${o?.date || ''}:${o?.id || ''}`));
            const newArchiveItems = dayOrders.filter(o => !existingKeys.has(`${o?.date || ''}:${o?.id || ''}`));
            const updatedArchived = [...archivedOrders, ...newArchiveItems];
            const updatedOrders = orders.filter(o => o?.date !== checkinDate);
            const nextDay = shiftDateValue(checkinDate, 1);
            const closingSummary = businessCalculationEngine.summarizeRange(checkinDate, checkinDate);
            const priorClosings = safeReadArray('neer_day_closings', []);
            const dayClosing = { id:`DAY-${checkinDate}`, date:checkinDate, closedAt:new Date().toISOString(), closedBy:currentUser?.user || 'Admin', summary:closingSummary, locked:true };
            const updatedClosings = [...priorClosings.filter(row => row.date !== checkinDate), dayClosing];
            
            setArchivedOrders(updatedArchived);
            setOrders(updatedOrders);
            setCheckinDate(nextDay);
            setRiderReportDate(nextDay);
            setRiderCashInputs({});
            setCheckinStates({});
            setSelectedRouteRiderId('');
            
            zahiStorage.setItem('neer_checkin_date', nextDay);
            zahiStorage.setItem('neer_archived_orders', JSON.stringify(updatedArchived));
            zahiStorage.setItem('neer_orders', JSON.stringify(updatedOrders));
            zahiStorage.setItem('neer_day_closings', JSON.stringify(updatedClosings));

            triggerToast(`Day closed. Active date moved to ${nextDay}.`, "success");
          }
        );
      };

      const handleRevertDayClose = () => {
        const previousDay = shiftDateValue(checkinDate, -1);
        const previousDayArchived = archivedOrders.filter(o => o?.date === previousDay);
        if (previousDayArchived.length === 0) {
          triggerToast(`No closed entries found for previous day ${previousDay}.`, "error");
          return;
        }

        triggerConfirmModal(
          "Revert Previous Day Close",
          `Restore ${previousDayArchived.length} archived order(s) for ${previousDay} and move active date back?`,
          "danger",
          () => {
            const activeKeys = new Set(orders.map(o => `${o?.date || ''}:${o?.id || ''}`));
            const restored = previousDayArchived.filter(o => !activeKeys.has(`${o?.date || ''}:${o?.id || ''}`));
            const updatedOrders = [...orders, ...restored];
            const updatedArchived = archivedOrders.filter(o => o?.date !== previousDay);
            
            setOrders(updatedOrders);
            setArchivedOrders(updatedArchived);
            setCheckinDate(previousDay);
            setRiderReportDate(previousDay);
            setRiderCashInputs({});
            zahiStorage.setItem('neer_checkin_date', previousDay);
            zahiStorage.setItem('neer_orders', JSON.stringify(updatedOrders));
            zahiStorage.setItem('neer_archived_orders', JSON.stringify(updatedArchived));
            
            triggerToast(`Day close reverted. Active date moved back to ${previousDay}.`, "success");
          }
        );
      };

      const handleEmptyJarMovement = (e) => {
        e.preventDefault();
        const customer = customers.find(item => item.id === emptyJarAdjustCustomerId);
        const enteredQty = Number(emptyJarAdjustQty);
        if (!customer || !Number.isFinite(enteredQty) || enteredQty === 0) {
          triggerToast('Select customer and enter a valid non-zero jar quantity.', 'error');
          return;
        }
        const magnitude = Math.abs(enteredQty);
        const delta = emptyJarAdjustType === 'Receive Empty Jar' ? -magnitude
          : emptyJarAdjustType === 'Return Empty Jar' ? magnitude
          : emptyJarAdjustType === 'Damage Adjustment' ? -magnitude
          : enteredQty;
        const previousBalance = Number(customer.emptyGallons) || 0;
        const newBalance = Math.max(0, previousBalance + delta);
        const appliedDelta = newBalance - previousBalance;
        const stamp = new Date().toISOString();
        const movement = {
          id: `JAR-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
          customerId: customer.id,
          customerName: customer.name,
          phone: customer.phone || '',
          type: emptyJarAdjustType,
          quantity: magnitude,
          delta: appliedDelta,
          previousBalance,
          balanceAfter: newBalance,
          notes: emptyJarAdjustNotes.trim(),
          date: getLocalISODate(),
          time: formatReceiptTime(stamp),
          createdAt: stamp,
          updatedAt: stamp,
          deviceId: getCloudDeviceId(),
          syncStatus: 'pending',
          deleted: false
        };
        setCustomers(prev => prev.map(item => item.id === customer.id ? { ...item, emptyGallons: newBalance, updatedAt: stamp, deviceId: getCloudDeviceId(), syncStatus: 'pending' } : item));
        setEmptyJarMovements(prev => [...prev, movement].slice(-10000));
        setTempGallons(prev => ({ ...prev, [customer.id]: newBalance }));
        setEmptyJarAdjustQty('');
        setEmptyJarAdjustNotes('');
        recordActivity('Empty Jar Movement', 'Empty Jars', `${customer.name}: ${emptyJarAdjustType} ${appliedDelta >= 0 ? '+' : ''}${appliedDelta}; balance ${newBalance}`);
        triggerToast(`Empty jar balance updated: ${newBalance}`, 'success');
      };

      const handleSaveIndividualGallons = (custId) => {
        const val = tempGallons[custId];
        if (val === undefined || val < 0) {
          triggerToast("Please enter a valid jar amount!", "error");
          return;
        }
        const stamp = new Date().toISOString();
        const customer = customers.find(c => c.id === custId);
        const previousBalance = Number(customer?.emptyGallons) || 0;
        const newBalance = Number(val);
        setCustomers(prev => prev.map(c => {
          if (c.id === custId) return { ...c, emptyGallons: newBalance, updatedAt: stamp, deviceId: getCloudDeviceId(), syncStatus: 'pending' };
          return c;
        }));
        if (customer && newBalance !== previousBalance) setEmptyJarMovements(prev => [...prev, { id:`JAR-${Date.now()}-${Math.random().toString(36).slice(2,7).toUpperCase()}`, customerId:custId, customerName:customer.name, phone:customer.phone||'', type:'Manual Adjustment (+/-)', quantity:Math.abs(newBalance-previousBalance), delta:newBalance-previousBalance, previousBalance, balanceAfter:newBalance, notes:'Saved from Empty Jar register', date:getLocalISODate(), time:formatReceiptTime(stamp), createdAt:stamp, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false }].slice(-10000));
        triggerToast("Outstanding empty jars saved!", "success");
      };

      const handleSaveAllGallons = () => {
        const stamp = new Date().toISOString();
        const movements = customers.filter(c => tempGallons[c.id] !== undefined && Number(tempGallons[c.id]) !== Number(c.emptyGallons || 0)).map((customer,index) => { const next=Number(tempGallons[customer.id]); const before=Number(customer.emptyGallons)||0; return { id:`JAR-${Date.now()}-${index}-${Math.random().toString(36).slice(2,6).toUpperCase()}`, customerId:customer.id, customerName:customer.name, phone:customer.phone||'', type:'Manual Adjustment (+/-)', quantity:Math.abs(next-before), delta:next-before, previousBalance:before, balanceAfter:next, notes:'Bulk save from Empty Jar register', date:getLocalISODate(), time:formatReceiptTime(stamp), createdAt:stamp, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false }; });
        setCustomers(prev => prev.map(c => {
          if (tempGallons[c.id] !== undefined) {
            return { ...c, emptyGallons: Number(tempGallons[c.id]), updatedAt: stamp, deviceId: getCloudDeviceId(), syncStatus: 'pending' };
          }
          return c;
        }));
        if (movements.length) setEmptyJarMovements(prev => [...prev, ...movements].slice(-10000));
        triggerToast("All empty bottle claims successfully saved!", "success");
      };

      const saveDirectEmptiesAdjust = () => {
        if (!activeCustomerToAdjust) return;
        const stamp = new Date().toISOString();
        const previousBalance = Number(activeCustomerToAdjust.emptyGallons) || 0;
        const newBalance = Math.max(0, Number(directEmptiesCount));
        setCustomers(prev => prev.map(c => {
          if (c.id === activeCustomerToAdjust.id) {
            return { ...c, emptyGallons: newBalance, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending' };
          }
          return c;
        }));
        if (newBalance !== previousBalance) setEmptyJarMovements(prev => [...prev, { id:`JAR-${Date.now()}-${Math.random().toString(36).slice(2,7).toUpperCase()}`, customerId:activeCustomerToAdjust.id, customerName:activeCustomerToAdjust.name, phone:activeCustomerToAdjust.phone||'', type:'Manual Adjustment (+/-)', quantity:Math.abs(newBalance-previousBalance), delta:newBalance-previousBalance, previousBalance, balanceAfter:newBalance, notes:'Customer profile adjustment', date:getLocalISODate(), time:formatReceiptTime(stamp), createdAt:stamp, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false }].slice(-10000));
        setAdjustEmptiesOpen(false);
        triggerToast("Amanat empty bottle claims corrected!", "success");
      };

      const handleReceiveRecovery = (e) => {
        e.preventDefault();
        if (!payCustId || Number(payAmount) <= 0) {
          triggerToast("Please pick a customer and type valid cash amount!", "error");
          return;
        }

        const customerObj = customers.find(c => c.id === payCustId);
        if (!customerObj) return;
        const selectedRider = payCollectionMode === 'Rider Cash' ? activeRiders.find(rider => rider.id === payRiderId) : null;
        if (payCollectionMode === 'Rider Cash' && !selectedRider) {
          triggerToast("Select the rider who received this payment.", "error");
          return;
        }

        const amount = Number(payAmount);
        const previousBalance = Number(customerObj.creditBalance || 0);
        const newBalance = calcLedgerBalance(previousBalance, 0, amount);
        const paymentId = formatDepositSlipId(depositSlipCounter);
        const paymentRecord = {
          id: paymentId,
          recordNo: createSequenceId('REC', payments),
          customerId: customerObj.id,
          customerName: customerObj.name,
          customerPhone: customerObj.phone || 'N/A',
          amount,
          date: checkinDate,
          time: formatReceiptTime(),
          createdAt: new Date().toISOString(),
          notes: payNotes || 'Route Cash Collection',
          staff: currentUser.user,
          collectionMode: payCollectionMode,
          paymentMethod: payCollectionMode === 'Online' ? 'Online' : 'Cash',
          collectionSource: payCollectionMode === 'Rider Cash' ? 'Rider' : (payCollectionMode === 'Online' ? 'Online' : 'Counter'),
          riderId: selectedRider?.id || '',
          riderName: selectedRider?.name || '',
          previousBalance,
          newBalance
        };
        setPayments(prev => [...prev, paymentRecord]);
        setDepositSlipCounter(prev => prev + 1);
        setCustomers(prev => prev.map(c => c.id === customerObj.id ? { ...c, creditBalance: newBalance } : c));
        handlePrintInvoice({
          id: paymentId,
          receiptTitle: 'CASH DEPOSIT SLIP',
          date: checkinDate,
          saleTime: formatReceiptTime(),
          customerName: customerObj.name,
          customerPhone: customerObj.phone || 'N/A',
          customerType: 'Regular Customer',
          items: [{ name: 'Recovery / Deposit', qty: 1, rate: amount, amount }],
          subtotal: 0,
          discount: 0,
          total: 0,
          previousBalance,
          depositAmount: amount,
          paidAmount: amount,
          cashReceived: amount,
          changeDue: 0,
          newBalance,
          paymentMode: payCollectionMode === 'Online' ? 'JazzCash / Bank' : payCollectionMode,
          paymentStatusLabel: newBalance === 0 ? 'PAID' : (newBalance < 0 ? 'ADVANCE' : 'PARTIAL'),
          staff: currentUser.user
        });

        setPayAmount('');
        setPayNotes('');
        setPayCollectionMode('Counter Cash');
        setPayRiderId('');
        setLedgerLookupId(customerObj.id);
        recordActivity('Payment received', 'Recovery', `${paymentId} - ${customerObj.name} - Rs. ${amount}`);
        triggerToast(`Deposit processed for ${customerObj.name}!`, "success");
      };
      const handleReceiveWholesaleRecovery = (e) => {
        e.preventDefault();
        const selectedDue = wholesaleOutstandingByShop.find(row => row.shop.id === wholesalePayShopId);
        const amount = Number(wholesalePayAmount);
        if (!selectedDue || !Number.isFinite(amount) || amount <= 0) {
          triggerToast('Wholesale shop aur valid amount select karein.', 'error');
          return;
        }
        const targetOrders = wholesalePayInvoiceId
          ? selectedDue.openOrders.filter(order => (order.invoice || order.id) === wholesalePayInvoiceId)
          : selectedDue.openOrders;
        if (targetOrders.length === 0) {
          triggerToast('Is shop ka selected credit invoice nahi mila.', 'error');
          return;
        }
        triggerConfirmModal(
          'Confirm Wholesale Recovery',
          `Receive Rs. ${amount.toLocaleString()} from ${selectedDue.shop.businessName} via ${wholesalePayMethod}?`,
          'success',
          () => {
            let left = amount;
            const paymentDate = checkinDate;
            const paymentStamp = Date.now();
            const targetIds = targetOrders.map(order => order.id);
            const previousBalance = selectedDue.due;
            const newBalance = calcLedgerBalance(previousBalance, 0, amount);
            setWholesaleOrders(prev => prev.map(order => {
              const matchTarget = targetOrders.some(target => target.id === order.id);
              if (!matchTarget || left <= 0) return order;
              const beforeRemaining = Number(order.remaining) || 0;
              const isLastTarget = targetIds[targetIds.length - 1] === order.id;
              const applied = isLastTarget ? left : Math.min(Math.max(0, beforeRemaining), left);
              left -= applied;
              const nextRemaining = beforeRemaining - applied;
              const nextPaid = (Number(order.paid) || 0) + applied;
              return {
                ...order,
                paid: nextPaid,
                remaining: nextRemaining,
                paymentStatus: nextRemaining <= 0 ? 'Paid' : 'Partially Paid',
                paymentHistory: [
                  ...(Array.isArray(order.paymentHistory) ? order.paymentHistory : []),
                  {
                    id: `WSP-${paymentStamp}-${order.invoice || order.id}`,
                    date: paymentDate,
                    time: formatReceiptTime(paymentStamp),
                    createdAt: new Date(paymentStamp).toISOString(),
                    amount: applied,
                    method: wholesalePayMethod,
                    user: currentUser.user,
                    note: wholesalePayNotes || 'Wholesale shop recovery',
                    remainingAfter: nextRemaining,
                    accountPreviousBalance: previousBalance,
                    accountBalanceAfter: newBalance
                  }
                ]
              };
            }));
            const wholesaleSlipId = formatDepositSlipId(depositSlipCounter);
            handlePrintInvoice({
              id: wholesaleSlipId,
              receiptTitle: 'CASH DEPOSIT SLIP',
              date: paymentDate,
              saleTime: formatReceiptTime(),
              customerName: selectedDue.shop.businessName,
              customerPhone: selectedDue.shop.mobile || 'N/A',
              customerType: 'Wholesale Shop',
              isWholesale: true,
              items: [{ name: 'Wholesale Recovery / Deposit', qty: 1, rate: amount, amount }],
              subtotal: 0,
              discount: 0,
              total: 0,
              previousBalance,
              depositAmount: amount,
              paidAmount: amount,
              cashReceived: amount,
              changeDue: 0,
              newBalance,
              paymentMode: wholesalePayMethod === 'Online' ? 'JazzCash / Bank' : wholesalePayMethod,
              paymentStatusLabel: newBalance === 0 ? 'PAID' : (newBalance < 0 ? 'ADVANCE' : 'PARTIAL'),
              staff: currentUser.user
            });
            setDepositSlipCounter(prev => prev + 1);
            setWholesaleLedgerShopId(selectedDue.shop.id);
            setWholesalePayInvoiceId('');
            setWholesalePayAmount('');
            setWholesalePayNotes('');
            setWholesalePayMethod('Counter Cash');
            recordActivity('Payment received', 'Wholesale Recovery', `${selectedDue.shop.businessName} - Rs. ${amount}`);
            triggerToast(`Wholesale recovery saved for ${selectedDue.shop.businessName}.`, 'success');
          }
        );
      };

      const handleAddProduct = (e) => {
        e.preventDefault();
        if (!prodName || Number(prodRetail) <= 0) {
          triggerToast("Please complete formulate catalog parameters!", "error");
          return;
        }
        const nextProductId = prodKey.trim() || createSequenceId('PRO', products);
        const exists = products.some(p => p.id.toLowerCase() === nextProductId.toLowerCase());
        if (exists) {
          triggerToast("Catalog key code is already in use!", "error");
          return;
        }

        setProducts(prev => [...prev, {
          id: nextProductId,
          name: prodName.trim(),
          retail: Number(prodRetail),
          packPrice: Number(prodRetail),
          singlePrice: Number(prodRetail),
          cost: Number(prodCost) || 0,
          singleCost: Number(prodCost) || 0,
          packUnits: Math.max(1, Number(prodPackUnits) || 12),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          deviceId: getCloudDeviceId(),
          syncStatus: 'pending',
          deleted: false
        }]);

        setProdKey('');
        setProdName('');
        setProdRetail('');
        setProdCost('');
        setProdPackUnits('12');
        triggerToast("Custom size formulated successfully!", "success");
      };

      const handleAddDailyExpense = (e) => {
        e.preventDefault();
        if (Number(expAmount) <= 0) {
          triggerToast("Please log valid expenditure amount!", "error");
          return;
        }
        const effectiveStaffUser = currentUser?.role === 'Staff' ? currentUser.user : expStaffUser;
        const expenseStaff = expOwnerType === 'Staff' ? staff.find(member => member.user === effectiveStaffUser) : null;
        const expenseRider = expOwnerType === 'Rider' ? riders.find(rider => rider.id === expRiderId) : null;
        if (expOwnerType === 'Staff' && !expenseStaff) {
          triggerToast("Select the staff member who made this expense.", "error");
          return;
        }
        if (expOwnerType === 'Rider' && !expenseRider) {
          triggerToast("Select the rider who made this expense.", "error");
          return;
        }
        setExpenses(prev => [...prev, {
          id: createSequenceId('EXP', prev),
          category: expCategory,
          amount: Number(expAmount),
          desc: expDesc || 'General daily spends',
          date: checkinDate,
          expenseOwnerType: expOwnerType,
          staffUser: expenseStaff?.user || '',
          staffName: expenseStaff?.user || '',
          riderId: expenseRider?.id || '',
          riderName: expenseRider?.name || '',
          spentById: expenseStaff?.id || expenseRider?.id || '',
          spentByName: expenseStaff?.user || expenseRider?.name || '',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          deviceId: getCloudDeviceId(),
          syncStatus: 'pending',
          deleted: false
        }]);

        setExpAmount('');
        setExpDesc('');
        triggerToast(`Expense deducted from ${expenseStaff?.user || expenseRider?.name} cash in hand.`, "success");
      };

      const handleAddFixedExpense = (e) => {
        e.preventDefault();
        if (Number(fixedExpAmount) <= 0 || !fixedExpMonth) {
          triggerToast("Please fill overhead parameters!", "error");
          return;
        }
        setFixedExpenses(prev => [...prev, {
          id: createSequenceId('EXP', prev),
          category: fixedExpCategory,
          amount: Number(fixedExpAmount),
          month: fixedExpMonth,
          date: checkinDate,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          deviceId: getCloudDeviceId(),
          syncStatus: 'pending',
          deleted: false
        }]);

        setFixedExpAmount('');
        setFixedExpMonth('');
        triggerToast("Fixed Overhead Bills recorded successfully!", "success");
      };

      const handleCreateCustomer = (e) => {
        e.preventDefault();
        if (!newCustName || !newCustPhone || !newCustArea) {
          triggerToast("Please complete required customer details!", "error");
          return;
        }

        const id = createSequenceId('CUS', customers);
        const stamp = new Date().toISOString();
        setCustomers(prev => [...prev, {
          id,
          name: newCustName.trim(),
          phone: newCustPhone.trim(),
          address: (newCustAddress && newCustAddress.trim()) || 'No Address',
          area: newCustArea.trim(),
          emptyGallons: Number(newCustEmpties) || 0,
          creditBalance: Number(newCustCredit) || 0,
          activeStatus: true,
          date: getLocalISODate(),
          createdAt: stamp,
          updatedAt: stamp,
          deviceId: getCloudDeviceId(),
          syncStatus: 'pending',
          deleted: false
        }]);

        if (Number(newCustEmpties) > 0) {
          setEmptyJarMovements(prev => [...prev, {
            id: `JAR-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
            customerId: id,
            customerName: newCustName.trim(),
            phone: newCustPhone.trim(),
            type: 'Opening Empty Jar Balance',
            quantity: Number(newCustEmpties),
            delta: Number(newCustEmpties),
            previousBalance: 0,
            balanceAfter: Number(newCustEmpties),
            notes: 'Opening balance from customer registration',
            date: getLocalISODate(),
            time: formatReceiptTime(stamp),
            createdAt: stamp,
            updatedAt: stamp,
            deviceId: getCloudDeviceId(),
            syncStatus: 'pending',
            deleted: false
          }].slice(-10000));
        }

        setNewCustName('');
        setNewCustPhone('');
        setNewCustAddress('');
        setNewCustArea('');
        setNewCustEmpties(0);
        setNewCustCredit(0);
        recordActivity('Customer added', 'Customers', `${newCustName} - ${newCustPhone}`);
        triggerToast(`Customer ${newCustName} added to directory!`, "success");
      };

      const startEditCustomer = (customer) => {
        if (!hasPermission('edit-records')) {
          triggerToast("Edit Records permission required.", "error");
          return;
        }
        setActiveCustomerToEdit(customer);
        setEditCustomerName(customer.name);
        setEditCustomerPhone(customer.phone);
        setEditCustomerAddress(customer.address);
        setEditCustomerArea(customer.area);
        setEditCustomerEmpties(customer.emptyGallons || 0);
        setEditCustomerModalOpen(true);
      };

      const saveEditCustomer = (e) => {
        if (e) e.preventDefault();
        if (!hasPermission('edit-records')) {
          setEditCustomerModalOpen(false);
          triggerToast("Edit Records permission required.", "error");
          return;
        }
        if (!editCustomerName || !editCustomerPhone || !editCustomerArea) {
          triggerToast("Please fill all required fields!", "error");
          return;
        }
        const editStamp = new Date().toISOString();
        setCustomers(prev => prev.map(c => {
          if (c.id === activeCustomerToEdit.id) {
            return {
              ...c,
              name: editCustomerName.trim(),
              phone: editCustomerPhone.trim(),
              address: editCustomerAddress.trim(),
              area: editCustomerArea.trim(),
              emptyGallons: Number(editCustomerEmpties),
              updatedAt: editStamp,
              deviceId: getCloudDeviceId(),
              syncStatus: 'pending'
            };
          }
          return c;
        }));
        setOrders(prev => prev.map(o => o?.customerId === activeCustomerToEdit.id ? { ...o, customerName: editCustomerName.trim() } : o).filter(Boolean));
        setArchivedOrders(prev => prev.map(o => o?.customerId === activeCustomerToEdit.id ? { ...o, customerName: editCustomerName.trim() } : o).filter(Boolean));
        setPayments(prev => prev.map(p => p?.customerId === activeCustomerToEdit.id ? { ...p, customerName: editCustomerName.trim() } : p).filter(Boolean));
        
        setEditCustomerModalOpen(false);
        recordActivity('Customer edited', 'Customers', `${editCustomerName.trim()} - ${editCustomerPhone.trim()}`);
        triggerToast("Customer profile updated successfully!", "success");
      };

      const handlePermanentDeleteCustomer = (customer) => {
        if (!hasPermission('delete-records') || !customer?.id) {
          triggerToast("Delete Records permission required.", "error");
          return;
        }
        const customerOrders = orders.filter(order => order?.customerId === customer.id);
        const customerArchivedOrders = archivedOrders.filter(order => order?.customerId === customer.id);
        const customerPayments = payments.filter(payment => payment?.customerId === customer.id);
        const linkedOrders = customerOrders.length + customerArchivedOrders.length;
        const linkedPayments = customerPayments.length;
        triggerConfirmModal(
          "Final Delete Customer",
          `Permanently delete ${customer.name}, ${linkedOrders} linked order(s) and ${linkedPayments} payment transaction(s) from every synced device? This cannot be restored.`,
          "danger",
          () => {
            queuePermanentDelete('customers', customer, 'Admin deleted customer');
            customerOrders.forEach(order => queuePermanentDelete('customerOrders', order, 'Admin deleted linked customer'));
            customerArchivedOrders.forEach(order => queuePermanentDelete('archivedOrders', order, 'Admin deleted linked customer'));
            customerPayments.forEach(payment => queuePermanentDelete('payments', payment, 'Admin deleted linked customer'));
            setCustomers(prev => prev.filter(item => item.id !== customer.id));
            setOrders(prev => prev.filter(order => order?.customerId !== customer.id));
            setArchivedOrders(prev => prev.filter(order => order?.customerId !== customer.id));
            setPayments(prev => prev.filter(payment => payment?.customerId !== customer.id));
            setCheckinStates(prev => {
              const next = { ...prev };
              delete next[customer.id];
              return next;
            });
            if (ledgerLookupId === customer.id) setLedgerLookupId('');
            if (activeCustomerToEdit?.id === customer.id) setEditCustomerModalOpen(false);
            recordActivity('Permanent Delete', 'Customers', `${customer.name} and ${linkedOrders + linkedPayments} linked record(s)`);
            triggerToast(`${customer.name} permanently deleted on all synced devices.`, "success");
          }
        );
      };

      const handleAreaChange = (val) => {
        setNewCustArea(val);
        if (!val) {
          setAreaSuggestions([]);
          return;
        }
        const matched = [...new Set(customers.map(c => c.area))]
          .filter(a => a.toLowerCase().includes(val.toLowerCase()));
        setAreaSuggestions(matched);
      };

      const saveOrderSettlement = () => {
        if (!activeOrderToSettle) return;
        const oId = activeOrderToSettle.id;
        const selectedRider = activeRiders.find(rider => rider.id === settlementRiderId);
        if (!selectedRider) {
          triggerToast("Select the rider who handled this delivery.", "error");
          return;
        }

        const customer = customers.find(c => c.id === activeOrderToSettle?.customerId);
        const product = products.find(p => p.id === activeOrderToSettle.product);
        const billingValue = product ? product.retail * activeOrderToSettle.qty : 0;
        const recoveryAmount = Number(settlementRecoveryAmount) || 0;
        if (recoveryAmount < 0 || (customer && recoveryAmount > Number(customer.creditBalance || 0))) {
          triggerToast("Recovery cannot exceed the customer's current outstanding dues.", "error");
          return;
        }
        
        if (settlePaymentType === 'Cancelled') {
          setOrders(prev => prev.map(o => o.id === oId ? { ...o, status: 'Cancelled', paymentStatus: 'Cancelled', riderId: selectedRider.id, riderName: selectedRider.name, cancelledAt: new Date().toISOString() } : o));
          setSettleModalOpen(false);
          triggerToast("Order Cancelled successfully!", "info");
          return;
        }

        setOrders(prev => prev.map(o => o.id === oId ? {
          ...o,
          status: 'Delivered',
          paymentStatus: settlePaymentType === 'Online' ? 'Received' : settlePaymentType,
          paymentMethod: settlePaymentType === 'Online' ? 'Online' : (settlePaymentType === 'Received' ? 'Rider Cash' : 'Udhaar'),
          collectionMode: settlePaymentType === 'Online' ? 'Rider Online' : (settlePaymentType === 'Received' ? 'Rider Cash' : 'Udhaar'),
          riderId: selectedRider.id,
          riderName: selectedRider.name,
          deliveredAt: new Date().toISOString(),
          cashCollected: settlePaymentType === 'Received' ? billingValue : 0,
          recoveryCollected: recoveryAmount
        } : o));
        
        if (customer) {
          setCustomers(prev => prev.map(c => {
            if (c.id === customer.id) {
              let extraUdhaar = settlePaymentType === 'Pending' ? billingValue : 0;
              let calculatedEmpties = c.emptyGallons;

              if (activeOrderToSettle.product === 'prod-19l') {
                const difference = activeOrderToSettle.qty - Number(returnedEmptiesCount);
                calculatedEmpties += difference;
              }

              return {
                ...c,
                emptyGallons: Math.max(0, calculatedEmpties),
                creditBalance: Math.max(0, Number(c.creditBalance || 0) + extraUdhaar - recoveryAmount)
              };
            }
            return c;
          }));
        }

        if (customer && recoveryAmount > 0) {
          setPayments(prev => [...prev, {
            id: `P-${Date.now()}`,
            customerId: customer.id,
            customerName: customer.name,
            amount: recoveryAmount,
            notes: `Collected by rider ${selectedRider.name} during delivery ${oId}`,
            date: checkinDate,
            staff: currentUser.user,
            collectionMode: settlePaymentType === 'Online' ? 'Rider Online' : 'Rider Cash',
            paymentMethod: settlePaymentType === 'Online' ? 'Online' : 'Cash',
            collectionSource: settlePaymentType === 'Online' ? 'Online' : 'Rider',
            riderId: selectedRider.id,
            riderName: selectedRider.name,
            sourceOrderId: oId
          }]);
        }

        setSettleModalOpen(false);
        triggerToast(`Order settled under rider ${selectedRider.name}!`, "success");
      };

      const handleAdminPaymentModeChange = (paymentId, collectionMode) => {
        if (currentUser?.role !== 'Admin') return;
        const fallbackRider = collectionMode === 'Rider Cash' ? activeRiders[0] : null;
        setPayments(prev => prev.map(payment => payment.id === paymentId ? {
          ...payment,
          collectionMode,
          paymentMethod: collectionMode === 'Online' ? 'Online' : 'Cash',
          collectionSource: collectionMode === 'Rider Cash' ? 'Rider' : (collectionMode === 'Online' ? 'Online' : 'Counter'),
          riderId: collectionMode === 'Rider Cash' ? (payment.riderId || fallbackRider?.id || '') : '',
          riderName: collectionMode === 'Rider Cash' ? (payment.riderName || fallbackRider?.name || '') : ''
        } : payment));
        triggerToast("Payment collection method updated.", "success");
      };

      const handleAdminPaymentRiderChange = (paymentId, riderId) => {
        if (currentUser?.role !== 'Admin') return;
        const rider = riders.find(item => item.id === riderId);
        setPayments(prev => prev.map(payment => payment.id === paymentId ? {
          ...payment,
          collectionMode: 'Rider Cash',
          paymentMethod: 'Cash',
          collectionSource: 'Rider',
          riderId: rider?.id || '',
          riderName: rider?.name || ''
        } : payment));
        triggerToast("Payment rider updated.", "success");
      };

      const handleToggleCustomerSelect = (id) => {
        setSelectedCustomerIds(prev => ({ ...prev, [id]: !prev[id] }));
      };

      const handleSelectAllCustomers = (e) => {
        const checked = e.target.checked;
        const updated = {};
        customers.forEach(c => {
          updated[c.id] = checked;
        });
        setSelectedCustomerIds(updated);
      };

      const handleBulkResetDues = () => {
        const targets = Object.keys(selectedCustomerIds).filter(id => selectedCustomerIds[id]);
        if (targets.length === 0) return;

        triggerConfirmModal(
          "Write Off Ledger Debts",
          `Are you sure you want to reset credit balances to 0 for ${targets.length} selected customers?`,
          "danger",
          () => {
            setCustomers(prev => prev.map(c => targets.includes(c.id) ? { ...c, creditBalance: 0 } : c));
            setSelectedCustomerIds({});
            triggerToast("Dues successfully written off!", "success");
          }
        );
      };

      const handleBulkResetEmpties = () => {
        const targets = Object.keys(selectedCustomerIds).filter(id => selectedCustomerIds[id]);
        if (targets.length === 0) return;

        triggerConfirmModal(
          "Reset Empty Jar Claims",
          `Reset empty bottle claim accounts back to 0 for ${targets.length} customers?`,
          "danger",
          () => {
            setCustomers(prev => prev.map(c => targets.includes(c.id) ? { ...c, emptyGallons: 0 } : c));
            setSelectedCustomerIds({});
            triggerToast("Empty Jars outstanding reset successfully!", "success");
          }
        );
      };

      const handleBulkDeleteCustomers = () => {
        if (!hasPermission('delete-records')) return triggerToast('Delete Records permission is required.', 'error');
        const targets = Object.keys(selectedCustomerIds).filter(id => selectedCustomerIds[id]);
        if (targets.length === 0) return;

        triggerConfirmModal(
          "Critical Wipe Selected Customers",
          `Are you sure you want to permanently erase selected ${targets.length} customers from database? This is irreversible.`,
          "danger",
          () => {
            customers.filter(customer => targets.includes(customer.id)).forEach(customer => queuePermanentDelete('customers', customer, 'Admin bulk customer delete'));
            orders.filter(order => targets.includes(order?.customerId)).forEach(order => queuePermanentDelete('customerOrders', order, 'Admin bulk customer delete'));
            archivedOrders.filter(order => targets.includes(order?.customerId)).forEach(order => queuePermanentDelete('archivedOrders', order, 'Admin bulk customer delete'));
            payments.filter(payment => targets.includes(payment?.customerId)).forEach(payment => queuePermanentDelete('payments', payment, 'Admin bulk customer delete'));
            setCustomers(prev => prev.filter(c => !targets.includes(c.id)));
            setOrders(prev => prev.filter(o => o && !targets.includes(o?.customerId)));
            setArchivedOrders(prev => prev.filter(o => o && !targets.includes(o?.customerId)));
            setPayments(prev => prev.filter(payment => !targets.includes(payment?.customerId)));
            setSelectedCustomerIds({});
            recordActivity('Permanent Delete', 'Customers', `${targets.length} customer profile(s) and linked records deleted`);
            triggerToast("Selected profiles permanently deleted on all synced devices.", "success");
          }
        );
      };

      const handleManualLogin = (e) => {
        e.preventDefault();
        if (currentDeviceBlockReason) {
          setLoginError(`${currentDeviceBlockReason} Open Device Management and use Register This Device.`);
          return;
        }
        const safeStaff = normalizeStaffWithAdminFallback(staff);
        const found = safeStaff.find(s => s.deleted !== true && String(s.user || '').toLowerCase() === loginUser.trim().toLowerCase() && s.pass === loginPass);
        if (found) {
          if (found.enabled === false) {
            setLoginError("This staff account is disabled. Contact Admin.");
            return;
          }
          resetCounterSaleDraft();
          setActiveTab('dashboard');
          setCurrentUser({ id:found.id, user: found.user, role: found.role, master: found.master === true, permissions:found.permissions || [] });
          recordActivity('Login', 'Security', `${found.user} signed in`);
          setLoginUser('');
          setLoginPass('');
          setLoginError('');
          triggerToast(`Logged in successfully as ${found.user}!`, "success");
        } else {
          setLoginError("Invalid Username ID or Password!");
        }
      };

      const handleRevertOrder = (order) => {
        const customer = customers.find(c => c.id === order?.customerId);
        const product = products.find(p => p.id === order.product);
        const billingValue = product ? product.retail * order.qty : 0;

        triggerConfirmModal(
          "Revert Order Status",
          `Are you sure you want to mark order ${order.id} back to Pending? This will reverse ledger updates.`,
          "danger",
          () => {
            setOrders(prev => prev.map(o => o.id === order.id ? { ...o, status: 'Pending', paymentStatus: 'Pending' } : o));

            if (customer) {
              setCustomers(prev => prev.map(c => {
                if (c.id === customer.id) {
                  const udhaarToDeduct = order.paymentStatus === 'Pending' ? billingValue : 0;
                  const bottleAdjustment = order.product === 'prod-19l' ? order.qty : 0;
                  return {
                    ...c,
                    creditBalance: Math.max(0, c.creditBalance - udhaarToDeduct),
                    emptyGallons: Math.max(0, c.emptyGallons - bottleAdjustment)
                  };
                }
                return c;
              }));
            }
            triggerToast("Order reverted to Pending queue!", "success");
          }
        );
      };

      const handleToggleCloudOnline = async () => {
        if (currentUser?.role !== 'Admin') return triggerToast("Only Admin can change Cloud / Offline Mode.", "error");
        if (!isCloudOnline) {
          if (!fbProjectId || !fbApiKey) {
            triggerToast("Please configure Firebase Project ID and API Key first.", "error");
            return;
          }
          zahiStorage.setItem('neer_fb_online', 'true');
          setIsCloudOnline(true);
          setCloudStatus('Cloud Mode ON - connecting...');
          await connectFirebaseAndSync(true);
        } else {
          setIsCloudOnline(false);
          zahiStorage.setItem('neer_fb_online', 'false');
          disconnectFirebaseRuntime('Offline Mode Active');
          triggerToast("Offline Mode Active. Firebase will not connect until Admin turns Cloud Mode ON.", "info");
        }
      };

      const handleManualCloudSync = async () => {
        if (!isCloudOnline || zahiStorage.getItem('neer_fb_online') !== 'true') {
          triggerToast("Offline Mode is ON. Admin must turn Cloud Mode ON before Sync Now.", "info");
          return;
        }
        if (!isCloudOnline || !cloudRuntimeRef.current.db) {
          await connectFirebaseAndSync(true);
          return;
        }
        try {
          setCloudBusy(true);
          setCloudStatus('Manual two-way sync...');
          await syncLocalDataToFirestore('manual-sync-now');
          const downloaded = await pullRemoteLiveRecordsOnce(cloudRuntimeRef.current.db, cloudRuntimeRef.current.modules);
          if (!cloudRuntimeRef.current.listenerUnsubscribe) startRealtimeCloudListeners(cloudRuntimeRef.current.db, cloudRuntimeRef.current.modules);
          const stamp = new Date().toISOString();
          zahiStorage.setItem('neer_fb_last_sync', stamp);
          const pendingAfterManual = getPendingSyncQueue().length;
          zahiStorage.setItem('neer_fb_pending_sync', pendingAfterManual ? 'true' : 'false');
          setCloudLastSync(stamp);
          setCloudStatus(pendingAfterManual ? `Cloud Mode ON · ${pendingAfterManual} pending retry` : 'Cloud Mode ON');
          setCloudError('');
          triggerToast(`Sync Now complete. ${downloaded} cloud update(s) checked${pendingAfterManual ? `; ${pendingAfterManual} item(s) will retry automatically` : ''}.`, 'success');
        } catch (error) {
          const detail = `${error?.code ? `${error.code}: ` : ''}${error?.message || String(error)}`;
          setCloudError(detail);
          setCloudStatus('Online Sync Error');
          triggerToast(`Sync Now failed: ${detail}`, 'error');
        } finally {
          setCloudBusy(false);
        }
      };

      const handleSaveCloudSettings = (e) => {
        e.preventDefault();
        if (currentUser?.role !== 'Admin') return triggerToast("Only Admin can change Firebase parameters.", "error");
        const oldConfig = {
          projectId: zahiStorage.getItem('neer_fb_project_id') || '',
          apiKey: zahiStorage.getItem('neer_fb_api_key') || '',
          authDomain: zahiStorage.getItem('neer_fb_auth_domain') || ''
        };
        const nextConfig = getFirebaseConfig();
        const changed = oldConfig.projectId !== nextConfig.projectId || oldConfig.apiKey !== nextConfig.apiKey || oldConfig.authDomain !== nextConfig.authDomain;
        const applySettings = async () => {
          disconnectFirebaseRuntime('Switching Firebase project...');
          clearOldFirebaseRuntimeCache();
          saveFirebaseSettingsToStorage();
          recordActivity('Settings changed', 'Firebase / Cloud Sync', `Project ${fbProjectId}`);
          triggerToast("Cloud configuration parameters saved.", "success");
          if (zahiStorage.getItem('neer_fb_online') === 'true') await connectFirebaseAndSync(true);
        };
        if (changed) {
          triggerConfirmModal(
            "Switch Firebase Project?",
            "Do you want to switch to this Firebase Project? Previous listeners will be disconnected and old cloud runtime cache will be cleared.",
            "warning",
            applySettings
          );
        } else {
          saveFirebaseSettingsToStorage();
          triggerToast("Cloud configuration parameters saved.", "success");
        }
      };

      const inventoryKey = (productId, unit = 'Pack') => unit === 'Single' ? `${productId}:Single` : productId;
      const getUnitPrice = (product, unit = 'Pack') => Number(unit === 'Single' ? (product?.singlePrice ?? product?.retail) : (product?.packPrice ?? product?.retail)) || 0;

      const inventorySummary = useMemo(() => {
        const summary = {};
        products.forEach(p => {
          summary[p.id] = { opening: Number(inventoryOpening[p.id]) || 0, stockIn: 0, manualOut: 0, autoOut: 0, unit:'Pack' };
          summary[`${p.id}:Single`] = { opening: Number(inventoryOpening[`${p.id}:Single`]) || 0, stockIn: 0, manualOut: 0, autoOut: 0, unit:'Single' };
        });
        inventoryMovements.filter(m => m && m.deleted !== true).forEach(m => {
          const key = inventoryKey(m.productId, m.unit || 'Pack');
          if (!summary[key]) summary[key] = { opening: 0, stockIn: 0, manualOut: 0, autoOut: 0, unit:m.unit || 'Pack' };
          if (m.type === 'Stock In') summary[key].stockIn += Number(m.qty) || 0;
          if (['Manual Stock Out','Stock Out','StockOut'].includes(m.type)) summary[key].manualOut += Number(m.qty) || 0;
        });
        [...orders, ...archivedOrders].filter(o => o?.inventoryTracked && o?.deleted !== true && o?.status !== 'Cancelled').forEach(o => {
          const items = Array.isArray(o.fullCart) ? o.fullCart : [{ id: o.product, qty: o.qty }];
          items.forEach(item => { const key=inventoryKey(item.id,item.unit || o.unit || 'Pack'); if (summary[key]) summary[key].autoOut += getLineDeliveredQty(item); });
        });
        wholesaleOrders.filter(o => o.deleted !== true && o.status !== 'Cancelled').forEach(o => getWholesaleOrderItems(o).forEach(item => { const key=inventoryKey(item.productId || item.id,item.unit || 'Pack'); if (summary[key]) summary[key].autoOut += getLineDeliveredQty(item); }));
        Object.values(summary).forEach(s => { s.balance = s.opening + s.stockIn - s.autoOut - s.manualOut; });
        return summary;
      }, [products, inventoryOpening, inventoryMovements, orders, archivedOrders, wholesaleOrders]);

      const storeInventorySummary = useMemo(() => {
        const summary = {};
        storeItems.forEach(item => {
          summary[item.id] = {
            opening: Number(item.openingStock) || 0,
            stockIn: 0,
            issued: 0,
            damage: 0,
            returnQty: 0,
            adjustment: 0,
            balance: Number(item.openingStock) || 0
          };
        });
        storeMovements.forEach(movement => {
          if (!summary[movement.itemId]) summary[movement.itemId] = { opening:0, stockIn:0, issued:0, damage:0, returnQty:0, adjustment:0, balance:0 };
          const qty = Number(movement.qty) || 0;
          const row = summary[movement.itemId];
          if (movement.type === 'Stock In / Purchase') row.stockIn += qty;
          else if (movement.type === 'Issue to Production') row.issued += qty;
          else if (movement.type === 'Damage / Wastage') row.damage += qty;
          else if (movement.type === 'Return') row.returnQty += qty;
          else if (movement.type === 'Manual Adjustment') row.adjustment += Number(movement.adjustmentQty ?? qty) || 0;
        });
        Object.values(summary).forEach(row => {
          row.balance = row.opening + row.stockIn + row.returnQty + row.adjustment - row.issued - row.damage;
        });
        return summary;
      }, [storeItems, storeMovements]);

      const storeLowStockItems = useMemo(() => storeItems.filter(item => item.active !== false && Number(storeInventorySummary[item.id]?.balance || 0) <= Number(item.lowStockLevel || 0)), [storeItems, storeInventorySummary]);

      const professionalAlerts = useMemo(() => {
        const alerts = [];
        const finishedLow = products.filter(product => {
          const packBal = Number(inventorySummary[product.id]?.balance || 0);
          const singleBal = Number(inventorySummary[`${product.id}:Single`]?.balance || 0);
          return packBal <= 0 && singleBal <= 0;
        });
        if (finishedLow.length) alerts.push({ id:'finished-low-stock', title:'Finished Stock Alert', message:`${finishedLow.length} product(s) need stock check.`, level:'warning', icon:'fa-box-open' });
        if (storeLowStockItems.length) alerts.push({ id:'store-low-stock', title:'Store Stock Alert', message:`${storeLowStockItems.length} raw/store item(s) are low.`, level:'warning', icon:'fa-warehouse' });
        if (financeSummary.totalCreditOutstanding > 0) alerts.push({ id:'pending-payments', title:'Pending Payments', message:`Outstanding Rs. ${Number(financeSummary.totalCreditOutstanding || 0).toLocaleString()}.`, level:'info', icon:'fa-file-invoice-dollar' });
        const pendingOrderCount = orders.filter(order => order.date === checkinDate && order.status === 'Pending').length + wholesaleOrders.filter(order => order.date === checkinDate && order.status !== 'Cancelled' && order.paymentStatus !== 'Paid').length;
        if (pendingOrderCount) alerts.push({ id:'pending-orders', title:'Pending Orders', message:`${pendingOrderCount} order(s) need attention today.`, level:'info', icon:'fa-truck' });
        const offlineDevices = devices.filter(device => device.id !== currentDeviceId && getDeviceOnlineStatus(device) === 'Offline');
        if (isCloudOnline && offlineDevices.length) alerts.push({ id:'device-offline', title:'Device Offline', message:`${offlineDevices.length} synced device(s) not recently active.`, level:'warning', icon:'fa-computer' });
        const lastBackupTime = getTimeValue(lastBackupAt);
        if (!lastBackupTime || Date.now() - lastBackupTime > 26 * 60 * 60 * 1000) alerts.push({ id:'backup-reminder', title:'Backup Reminder', message:'Auto backup is pending today. Open Settings > Backup.', level:'info', icon:'fa-download' });
        if (isCloudOnline && (cloudError || zahiStorage.getItem('neer_fb_pending_sync') === 'true')) alerts.push({ id:'sync-warning', title:'Firebase Sync Warning', message:cloudError || 'Pending offline changes are waiting to sync.', level:'warning', icon:'fa-cloud-arrow-up' });
        return alerts.slice(0, 8);
      }, [products, inventorySummary, storeLowStockItems, financeSummary, orders, wholesaleOrders, devices, currentDeviceId, checkinDate, cloudError, cloudLastSync, lastBackupAt]);

      const supplierLedgerSummary = useMemo(() => suppliers.map(supplier => {
        const supplierPurchases = purchases.filter(purchase => purchase.supplierId === supplier.id);
        const totalPurchase = supplierPurchases.reduce((sum, purchase) => sum + (Number(purchase.netAmount) || 0), 0);
        const directPaid = supplierPurchases.reduce((sum, purchase) => sum + (Number(purchase.paidAmount) || 0), 0);
        const laterPaid = supplierPayments.filter(payment => payment.supplierId === supplier.id).reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
        const opening = Number(supplier.openingBalance) || 0;
        return { supplier, totalPurchase, paid: directPaid + laterPaid, balance: opening + totalPurchase - directPaid - laterPaid };
      }), [suppliers, purchases, supplierPayments]);

      const supplierStatementRows = useMemo(() => {
        const supplierId = supplierPaymentForm.supplierId;
        if (!supplierId) return [];
        const supplier = suppliers.find(item => item.id === supplierId);
        let running = Number(supplier?.openingBalance) || 0;
        const rows = [
          ...purchases.filter(row => row.supplierId === supplierId).map(row => ({ id:row.id, stamp:row.createdAt || `${row.date} 00:00:00`, date:row.date, type:'Purchase', detail:`${row.invoiceNo} - ${row.itemName} x ${row.qty}`, debit:Number(row.netAmount)||0, credit:Number(row.paidAmount)||0, method:row.paymentMethod })),
          ...supplierPayments.filter(row => row.supplierId === supplierId).map(row => ({ id:row.id, stamp:row.createdAt || `${row.date} 00:00:00`, date:row.date, type:'Supplier Payment', detail:row.notes || 'Payment posted', debit:0, credit:Number(row.amount)||0, method:row.paymentMethod }))
        ].sort((a,b)=>String(a.stamp).localeCompare(String(b.stamp)));
        return rows.map(row => { running = running + row.debit - row.credit; return { ...row, balance:running }; }).reverse();
      }, [supplierPaymentForm.supplierId, suppliers, purchases, supplierPayments]);

      const dashboardDateRange = useMemo(() => {
        const end = getLocalISODate();
        const today = new Date(`${end}T12:00:00`);
        const startDate = new Date(today);
        if (dashboardRange === 'Last 7 Days') startDate.setDate(startDate.getDate() - 6);
        else if (dashboardRange === 'Last 30 Days') startDate.setDate(startDate.getDate() - 29);
        else if (dashboardRange === 'This Month') startDate.setDate(1);
        return { start: dashboardRange === 'Today' ? end : getLocalISODate(startDate), end };
      }, [dashboardRange]);

      const dashboardProfessionalSummary = useMemo(() => {
        const summary = businessCalculationEngine.summarizeRange(dashboardDateRange.start, dashboardDateRange.end);
        return {
          sale:summary.netSales,
          grossSales:summary.grossSales,
          discount:summary.discount,
          recovery:summary.recovery,
          wholesaleSale:summary.wholesaleSales,
          expensesTotal:summary.expenses,
          netProfit:summary.netProfit,
          cashInHand:summary.cashInHand,
          online:summary.onlineSales + summary.onlineRecovery
        };
      }, [dashboardDateRange, businessCalculationEngine]);

      const globalSearchResults = useMemo(() => {
        const query = String(globalSearch || '').trim().toLowerCase();
        if (query.length < 2) return [];
        const results = [];
        const add = (type, title, detail, tab, id, mode='') => results.push({ type, title, detail, tab, id, mode });
        customers.forEach(item => {
          if ([item.name,item.phone,item.id,item.address].some(value => String(value || '').toLowerCase().includes(query))) {
            add('Customer', item.name, item.phone || item.address, 'customers', item.id);
            add('Customer Ledger', item.name, `Ledger balance Rs. ${Number(item.creditBalance || 0).toLocaleString()}`, 'ledger', item.id, 'customer-ledger');
            add('Empty Jar', item.name, `${Number(item.emptyGallons || 0)} outstanding jars`, 'gallon-ledger', item.id, 'empty-jar');
          }
        });
        wholesaleCustomers.forEach(item => {
          if ([item.businessName,item.mobile,item.ownerName,item.id].some(value => String(value || '').toLowerCase().includes(query))) {
            add('Wholesale Shop', item.businessName, item.mobile || item.ownerName, 'wholesale', item.id);
            add('Wholesale Ledger', item.businessName, item.mobile || item.ownerName || 'Shop account', 'ledger', item.id, 'wholesale-ledger');
          }
        });
        distributors.forEach(item => {
          if ([item.companyName,item.mobile,item.ownerName,item.id,item.city,item.area,item.route].some(value => String(value || '').toLowerCase().includes(query))) {
            const distributorBalance = (Number(item.openingBalance)||0)
              + distributorOrders.filter(order => order.distributorId === item.id && order.status !== 'Cancelled').reduce((sum, order) => sum + (Number(order.remaining)||0), 0)
              - distributorPayments.filter(payment => payment.distributorId === item.id).reduce((sum, payment) => sum + (Number(payment.amount)||0), 0);
            add('Distributor', item.companyName, item.mobile || item.ownerName, 'distribution', item.id, 'distributor');
            add('Distributor Ledger', item.companyName, `Outstanding Rs. ${Number(distributorBalance || 0).toLocaleString()}`, 'distribution', item.id, 'distribution-ledger');
          }
        });
        suppliers.forEach(item => { if ([item.name,item.mobile,item.contactPerson,item.id].some(value => String(value || '').toLowerCase().includes(query))) add('Supplier', item.name, item.mobile || item.contactPerson, 'suppliers', item.id); });
        products.forEach(item => { if ([item.name,item.id].some(value => String(value || '').toLowerCase().includes(query))) add('Product', item.name, item.id, 'products', item.id); });
        storeItems.forEach(item => { if ([item.name,item.category,item.id].some(value => String(value || '').toLowerCase().includes(query))) add('Store Item', item.name, item.category, 'store', item.id); });
        [...orders, ...archivedOrders].forEach(item => { if ([item.id,item.invoice,item.invoiceNo,item.orderNo,item.customerName,item.phone].some(value => String(value || '').toLowerCase().includes(query))) add('Invoice / Order', item.invoice || item.invoiceNo || item.id, item.customerName, 'danger-zone', item.id); });
        wholesaleOrders.forEach(item => { if ([item.id,item.invoice,item.invoiceNo,item.orderNo,item.shopName].some(value => String(value || '').toLowerCase().includes(query))) add('Wholesale Invoice', item.invoice || item.invoiceNo || item.id, item.shopName, 'wholesale-orders', item.id); });
        distributorOrders.forEach(item => { if ([item.id,item.invoice,item.invoiceNo,item.orderNo,item.distributorName].some(value => String(value || '').toLowerCase().includes(query))) add('Distributor Invoice', item.invoice || item.invoiceNo || item.id, item.distributorName, 'distribution', item.id, 'distribution-order'); });
        payments.forEach(item => { if ([item.id,item.invoice,item.customerName,item.notes,item.paymentMethod,item.collectionMode].some(value => String(value || '').toLowerCase().includes(query))) add('Payment', item.id, `${item.customerName} - Rs. ${Number(item.amount || 0).toLocaleString()}`, 'ledger', item.id); });
        emptyJarMovements.forEach(item => { if ([item.id,item.customerName,item.phone,item.type,item.notes].some(value => String(value || '').toLowerCase().includes(query))) add('Empty Jar Movement', item.customerName, `${item.type}: ${Number(item.delta)>=0?'+':''}${Number(item.delta)||0}`, 'gallon-ledger', item.customerId, 'empty-jar'); });
        return results.slice(0, 24);
      }, [globalSearch, customers, wholesaleCustomers, distributors, distributorOrders, distributorPayments, suppliers, products, storeItems, orders, archivedOrders, wholesaleOrders, payments, emptyJarMovements]);

      const inventoryLedgerEntries = useMemo(() => {
        const entries = inventoryMovements.map(m => ({ ...m, unit:m.unit || 'Pack', sortKey:`${m.date || ''} ${m.time || ''}` }));
        [...orders, ...archivedOrders].filter(o => o?.inventoryTracked && o?.status !== 'Cancelled').forEach(o => {
          const items = Array.isArray(o.fullCart) ? o.fullCart : [{ id:o.product, qty:o.qty }];
          items.forEach(item => entries.push({ id:`AUTO-${o.id}-${item.id}`, date:o.date, time:o.saleTime || o.time || '', productId:item.id, unit:item.unit || o.unit || 'Pack', type:'Auto Stock Out', qty:getLineDeliveredQty(item), reference:o.id, note:o.customerName || 'Retail Sale', user:o.staff || '', sortKey:`${o.date || ''} ${o.saleTime || o.time || ''}` }));
        });
        wholesaleOrders.filter(o => o.status !== 'Cancelled').forEach(o => getWholesaleOrderItems(o).forEach(item => entries.push({ id:`AUTO-${o.id}-${item.productId || item.id}`, date:o.date, time:o.createdAt ? new Date(o.createdAt).toLocaleTimeString() : '', productId:item.productId || item.id, unit:item.unit || 'Pack', type:'Auto Stock Out', qty:getLineDeliveredQty(item), reference:o.invoice, note:o.shopName, user:o.user || '', sortKey:o.createdAt || `${o.date || ''}` })));
        distributorOrders.filter(o => o.status !== 'Cancelled').forEach(o => getDistributorOrderItems(o).forEach(item => entries.push({ id:`AUTO-DIST-${o.id}-${item.productId || item.id}`, date:o.date, time:o.createdAt ? new Date(o.createdAt).toLocaleTimeString() : '', productId:item.productId || item.id, unit:item.unit || 'Pack', type:'Auto Stock Out', qty:getLineDeliveredQty(item), reference:o.invoice, note:`Distributor: ${o.distributorName || ''}`, user:o.user || '', sortKey:o.createdAt || `${o.date || ''}` })));
        entries.sort((a,b) => String(a.sortKey).localeCompare(String(b.sortKey)));
        const running = {}; products.forEach(p => { running[p.id] = Number(inventoryOpening[p.id]) || 0; running[`${p.id}:Single`] = Number(inventoryOpening[`${p.id}:Single`]) || 0; });
        return entries.map(entry => {
          const key=inventoryKey(entry.productId,entry.unit);
          const opening = Number(running[key]) || 0;
          const qty = Math.max(0, Number(entry.qty) || 0);
          const type = String(entry.type || '');
          const reason = String(entry.reason || '');
          const isStockIn = type === 'Stock In';
          const isReturnIn = /return/i.test(type) || /return/i.test(reason);
          const isDamage = /damage|waste|expired/i.test(`${type} ${reason}`);
          const isAutoOut = type === 'Auto Stock Out';
          const isManualOut = !isStockIn && !isReturnIn && !isAutoOut && !isDamage;
          const stockIn = isStockIn ? qty : 0;
          const returnIn = isReturnIn ? qty : 0;
          const autoOut = isAutoOut ? qty : 0;
          const damageWaste = isDamage ? qty : 0;
          const manualOut = isManualOut ? qty : 0;
          running[key] = opening + stockIn + returnIn - autoOut - manualOut - damageWaste;
          return { ...entry, opening, stockIn, returnIn, autoOut, manualOut, damageWaste, balance:Number(running[key]) || 0 };
        });
      }, [inventoryMovements, orders, archivedOrders, wholesaleOrders, distributorOrders, products, inventoryOpening]);

      const filteredInventoryLedgerEntries = useMemo(() => inventoryLedgerEntries.filter(entry => {
        if (inventoryLedgerProduct !== 'All' && entry.productId !== inventoryLedgerProduct) return false;
        if (inventoryLedgerType !== 'All' && entry.type !== inventoryLedgerType) return false;
        if (inventoryLedgerFrom && String(entry.date || '') < inventoryLedgerFrom) return false;
        if (inventoryLedgerTo && String(entry.date || '') > inventoryLedgerTo) return false;
        return true;
      }), [inventoryLedgerEntries, inventoryLedgerProduct, inventoryLedgerType, inventoryLedgerFrom, inventoryLedgerTo]);

      const hasStock = (items) => {
        const grouped = {};
        items.forEach(item => { const key=inventoryKey(item.id,item.unit || 'Pack'); grouped[key] = (grouped[key] || 0) + (Number(item.qty) || 0); });
        const short = Object.entries(grouped).find(([key, qty]) => {
          const isSingle=key.endsWith(':Single'); const id=isSingle?key.slice(0,-7):key; const unit=isSingle?'Single':'Pack';
          const configured = Object.prototype.hasOwnProperty.call(inventoryOpening, key) || inventoryMovements.some(m => m.productId === id && (m.unit || 'Pack') === unit);
          return configured && (inventorySummary[key]?.balance || 0) < qty;
        });
        if (short) {
          const isSingle=short[0].endsWith(':Single'); const id=isSingle?short[0].slice(0,-7):short[0]; const unit=isSingle?'Single':'Pack'; const product=products.find(p=>p.id===id);
          triggerToast(`Stock not available: ${product?.name || id} ${unit} (Balance ${inventorySummary[short[0]]?.balance || 0}).`, 'error');
          return false;
        }
        return true;
      };

      const handleInventoryMovement = (e) => {
        e.preventDefault();
        const qty = Number(inventoryQty);
        if (!inventoryProductId || qty <= 0) return triggerToast('Enter a valid stock quantity.', 'error');
        if (inventoryAction === 'Manual Stock Out' && !hasStock([{ id: inventoryProductId, unit:inventoryUnit, qty }])) return;
        const current = inventorySummary[inventoryKey(inventoryProductId,inventoryUnit)]?.balance || 0;
        const nextBalance = inventoryAction === 'Stock In' ? current + qty : current - qty;
        setInventoryMovements(prev => [...prev, { id:`STK-${Date.now()}`, date:getLocalISODate(), time:new Date().toLocaleTimeString(), productId:inventoryProductId, unit:inventoryUnit, type:inventoryAction, qty, reason:inventoryAction === 'Manual Stock Out' ? inventoryReason : '', note:inventoryNote.trim(), balance:nextBalance, reference:'Manual Entry', user:currentUser.user }]);
        setInventoryQty(''); setInventoryNote('');
        recordActivity('Inventory movement', 'Finished Product Inventory', `${inventoryAction}: ${products.find(product=>product.id===inventoryProductId)?.name || inventoryProductId} ${qty} ${inventoryUnit}`);
        triggerToast(`${inventoryAction} saved successfully.`, 'success');
      };

      const exportCSV = (filename, rows) => {
        if (!hasPermission('export')) return triggerToast('Access Denied: Export permission required.', 'error');
        if (!rows.length) return triggerToast('No records available to export.', 'error');
        const headers = Object.keys(rows[0]);
        const csv = [headers.join(','), ...rows.map(row => headers.map(h => `"${String(row[h] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
        const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([csv], { type:'text/csv;charset=utf-8' })); link.download = filename; link.click(); URL.revokeObjectURL(link.href);
      };

      const printBusinessReport = (title, headers, rows) => {
        if (!hasPermission('print')) return triggerToast('Access Denied: Print permission required.', 'error');
        const tableRows = rows.map(row => `<tr>${row.map(cell => `<td>${String(cell ?? '')}</td>`).join('')}</tr>`).join('');
        const frame=document.createElement('iframe');
        frame.style.cssText='position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
        const logoHtml = printSettings?.showLogo !== false ? `<img src="${companySettings?.logo || 'vendor/neer-pos-logo.png'}" style="max-height:70px;max-width:160px;object-fit:contain;margin-bottom:8px"/>` : '';
        frame.srcdoc=`<html><head><title>${title}</title><style>body{font-family:Arial;padding:25px;color:#111}h1{font-size:22px;margin:0}p{font-size:11px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #999;padding:7px;text-align:left}th{background:#20b2aa;color:#fff}.brand{display:flex;align-items:center;gap:12px;margin-bottom:10px}</style></head><body><div class="brand">${logoHtml}<div><h1>${companySettings?.softwareName || 'Zahi Water Management'}</h1><p>${companySettings?.phone || ''} ${companySettings?.email ? ` | ${companySettings.email}` : ''}</p></div></div><h2>${title}</h2><p>Generated: ${new Date().toLocaleString()} | User: ${currentUser.user}</p><table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${tableRows}</tbody></table></body></html>`;
        frame.onload=()=>{ try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch(error) { triggerToast('Print could not start. Please try again.', 'error'); } setTimeout(()=>frame.remove(),1500); };
        document.body.appendChild(frame);
      };

      const resetDistributorForm = () => { setDistributorEditingId(''); setDistributorForm(DEFAULT_DISTRIBUTOR_FORM); };
      const getDistributorPrice = (product, unit = 'Pack') => {
        const key = `${product?.id || ''}:${unit || 'Pack'}`;
        const custom = Number(distributorPrices?.[key]?.price);
        if (Number.isFinite(custom) && custom > 0) return custom;
        if (unit === 'Single') return Number(product?.singlePrice || product?.retail || 0);
        return Number(product?.dealerPrice || product?.wholesalePrice || product?.packPrice || product?.retail || 0);
      };
      const handleSaveDistributor = (e) => {
        e.preventDefault();
        if (!distributorForm.companyName.trim() || !distributorForm.mobile.trim()) return triggerToast('Company Name and Mobile are required.', 'error');
        const stamp = new Date().toISOString();
        const normalized = {
          ...distributorForm,
          creditLimit:Number(distributorForm.creditLimit)||0,
          openingBalance:Number(distributorForm.openingBalance)||0,
          securityDeposit:Number(distributorForm.securityDeposit)||0,
          updatedAt:stamp,
          deviceId:getCloudDeviceId(),
          syncStatus:'pending',
          deleted:false
        };
        if (distributorEditingId) setDistributors(prev => prev.map(item => item.id === distributorEditingId ? { ...item, ...normalized } : item));
        else setDistributors(prev => [...prev, { ...normalized, id:createSequenceId('DST', prev), createdAt:stamp }]);
        recordActivity(distributorEditingId ? 'Distributor updated' : 'Distributor added', 'Distribution', distributorForm.companyName);
        resetDistributorForm();
        triggerToast('Distributor saved successfully.', 'success');
      };
      const editDistributor = (row) => {
        setDistributorEditingId(row.id);
        setDistributorForm({ ...DEFAULT_DISTRIBUTOR_FORM, ...row });
        setDistributionSubTab('master');
      };
      const disableDistributor = (row) => {
        const stamp = new Date().toISOString();
        setDistributors(prev => prev.map(item => item.id === row.id ? { ...item, status:item.status === 'Inactive' ? 'Active' : 'Inactive', updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending' } : item));
      };
      const deleteDistributor = (row) => {
        if (currentUser?.role !== 'Admin' && !hasPermission('distribution-delete')) return triggerToast('Distribution Delete permission required.', 'error');
        const linked = distributorOrders.filter(order => order.distributorId === row.id);
        if (linked.length) return triggerToast('This distributor has transactions and cannot be deleted. Disable instead.', 'error');
        triggerConfirmModal('Delete Distributor', `${row.companyName} will be deleted. Continue?`, 'danger', () => {
          setDistributors(prev => prev.filter(item => item.id !== row.id));
          recordActivity('Distributor deleted', 'Distribution', row.companyName);
        });
      };
      const filteredDistributors = useMemo(() => {
        const query = String(distributorSearch || '').toLowerCase();
        return distributors.filter(row => row.deleted !== true && (!query || [row.id,row.companyName,row.ownerName,row.mobile,row.city,row.area,row.route].some(value => String(value || '').toLowerCase().includes(query))));
      }, [distributors, distributorSearch]);
      const distributorLineDraft = useMemo(() => {
        const quantity = Math.max(0, Number(distributorOrderForm.qty) || 0);
        const freeQty = Math.max(0, Number(distributorOrderForm.freeQty) || 0);
        const rate = Math.max(0, Number(distributorOrderForm.rate) || 0);
        return { quantity, freeQty, deliveredQty:quantity + freeQty, rate, gross:quantity * rate };
      }, [distributorOrderForm.qty, distributorOrderForm.freeQty, distributorOrderForm.rate]);
      const distributorCartTotals = useMemo(() => {
        const gross = distributorCart.reduce((sum, item) => sum + (Number(item.gross) || 0), 0);
        const rawDiscount = Math.max(0, Number(distributorOrderForm.discount) || 0);
        const discount = distributorDiscountMode === '%' ? Math.min(gross, (gross * Math.min(rawDiscount, 100)) / 100) : Math.min(gross, rawDiscount);
        const total = gross - discount;
        const paidInput = Math.min(total, Math.max(0, Number(distributorOrderForm.paid) || 0));
        const paid = ['Cash','Bank','JazzCash','EasyPaisa','Online'].includes(distributorOrderForm.paymentMethod) ? total : paidInput;
        return { gross, discount, total, paid, remaining:total-paid };
      }, [distributorCart, distributorOrderForm.discount, distributorOrderForm.paid, distributorOrderForm.paymentMethod, distributorDiscountMode]);
      const handleAddDistributorCartItem = () => {
        const product = products.find(p => p.id === distributorOrderForm.productId);
        const qty = Number(distributorOrderForm.qty) || 0;
        const freeQty = Math.max(0, Number(distributorOrderForm.freeQty) || 0);
        const rate = Number(distributorOrderForm.rate) || 0;
        const unit = distributorOrderForm.unit || 'Pack';
        if (!product || qty <= 0 || rate <= 0) return triggerToast('Product, quantity and rate are required.', 'error');
        const draftItems = [...distributorCart, { id:`DLI-${Date.now()}`, productId:product.id, productName:product.name, unit, qty, paidQty:qty, freeQty, rate, gross:qty * rate }];
        if (!hasStock(draftItems.map(item => ({ id:item.productId, unit:item.unit, qty:getLineDeliveredQty(item) })))) return;
        setDistributorCart(draftItems);
        setDistributorOrderForm(prev => ({ ...prev, qty:1, freeQty:0, rate:getDistributorPrice(product, unit), paid:['Cash','Bank','JazzCash','EasyPaisa','Online'].includes(prev.paymentMethod) ? 0 : prev.paid }));
      };
      const handleDistributorCartQty = (lineId, change) => setDistributorCart(prev => prev.map(item => item.id === lineId ? { ...item, qty:Math.max(1,(Number(item.qty)||1)+change), gross:Math.max(1,(Number(item.qty)||1)+change)*(Number(item.rate)||0) } : item));
      const handleSaveDistributorOrder = (e) => {
        e.preventDefault();
        const distributor = distributors.find(row => row.id === distributorOrderForm.distributorId);
        if (!distributor) return triggerToast('Select distributor first.', 'error');
        const product = products.find(p => p.id === distributorOrderForm.productId);
        const inlineQty = Number(distributorOrderForm.qty) || 0;
        const inlineRate = Number(distributorOrderForm.rate) || 0;
        const inlineFreeQty = Math.max(0, Number(distributorOrderForm.freeQty) || 0);
        const effectiveCart = distributorCart.length ? distributorCart : (product && inlineQty > 0 && inlineRate > 0 ? [{ id:`DLI-${Date.now()}`, productId:product.id, productName:product.name, unit:distributorOrderForm.unit || 'Pack', qty:inlineQty, paidQty:inlineQty, freeQty:inlineFreeQty, rate:inlineRate, gross:inlineQty * inlineRate }] : []);
        if (!effectiveCart.length) return triggerToast('Add at least one product.', 'error');
        if (!hasStock(effectiveCart.map(item => ({ id:item.productId, unit:item.unit, qty:getLineDeliveredQty(item) })))) return;
        const gross = effectiveCart.reduce((sum,item)=>sum+(Number(item.gross)||0),0);
        const rawDiscount = Math.max(0, Number(distributorOrderForm.discount) || 0);
        const discount = distributorDiscountMode === '%' ? Math.min(gross, (gross * Math.min(rawDiscount, 100)) / 100) : Math.min(gross, rawDiscount);
        const total = gross - discount;
        const paidInput = Math.min(total, Math.max(0, Number(distributorOrderForm.paid) || 0));
        const paid = ['Cash','Bank','JazzCash','EasyPaisa','Online'].includes(distributorOrderForm.paymentMethod) ? total : paidInput;
        const previousDue = (Number(distributor.openingBalance)||0) + distributorOrders.filter(o => o.distributorId === distributor.id && o.status !== 'Cancelled').reduce((sum,o)=>sum+(Number(o.remaining)||0),0) - distributorPayments.filter(p => p.distributorId === distributor.id).reduce((sum,p)=>sum+(Number(p.amount)||0),0);
        if (distributorOrderForm.paymentMethod === 'Credit' && Number(distributor.creditLimit) > 0 && previousDue + (total-paid) > Number(distributor.creditLimit)) return triggerToast(`Distributor credit limit exceeded.`, 'error');
        const nextNo = distributorOrders.reduce((max, order) => { const match=String(order.invoice||order.id||'').toLowerCase().match(/^di(\d+)$/); return Math.max(max, match?Number(match[1]):0); },0)+1;
        const invoice = `di${String(nextNo).padStart(3,'0')}`;
        const stamp = new Date().toISOString();
        const newBalance = calculateLedgerBalance(previousDue, total, paid);
        const order = { ...distributorOrderForm, id:invoice, invoice, date:checkinDate, saleTime:formatReceiptTime(stamp), distributorName:distributor.companyName, productName:effectiveCart.map(item=>item.productName).join(', '), items:effectiveCart, gross, discount, total, paid, paidAmount:paid, previousBalance:previousDue, newBalance, remaining:total-paid, paymentStatus:newBalance <= 0 ? 'Paid' : paid > 0 ? 'Partially Paid' : 'Unpaid', collectionMode:distributorOrderForm.paymentMethod, paymentHistory:paid>0?[{ id:`DSP-${Date.now()}`, date:checkinDate, time:formatReceiptTime(stamp), createdAt:stamp, amount:paid, method:distributorOrderForm.paymentMethod, user:currentUser.user, note:'Initial distributor invoice payment', initialPayment:true, remainingAfter:total-paid, accountPreviousBalance:previousDue, accountBalanceAfter:newBalance }]:[], createdAt:stamp, updatedAt:stamp, user:currentUser.user, deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false };
        setDistributorOrders(prev => [...prev, order]);
        setDistributorCart([]);
        setDistributorOrderForm({ distributorId:'', productId:'prod-500ml', unit:'Pack', qty:1, freeQty:0, rate:0, discount:0, paid:0, status:'Pending', paymentMethod:'Credit' });
        handlePrintInvoice({ id:invoice, date:checkinDate, saleTime:formatReceiptTime(stamp), createdAt:stamp, customerName:distributor.companyName, customerPhone:distributor.mobile, customerType:'Distributor', items:effectiveCart.map(item=>({ name:`${item.productName} (${item.unit || 'Pack'})`, qty:getLinePaidQty(item), paidQty:getLinePaidQty(item), freeQty:getSchemeFreeQty(item), rate:item.rate, amount:getLineRevenue(item,item.rate) })), subtotal:gross, discount, total, previousBalance:previousDue, paidAmount:paid, newBalance, cashReceived:paid, changeDue:0, paymentMode:distributorOrderForm.paymentMethod, paymentStatusLabel:newBalance <= 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID', staff:currentUser.user }, { forcePreview:true });
        recordActivity('Distributor order', 'Distribution', `${invoice}: ${distributor.companyName} Rs. ${total}`);
      };
      const filteredDistributorOrders = useMemo(() => {
        const query = String(distributorOrderSearch || '').toLowerCase();
        return distributorOrders.filter(order => order.deleted !== true && (!distributorOrderDate || order.date === distributorOrderDate) && (!query || [order.invoice,order.distributorName,order.productName,order.status,order.paymentMethod].some(value => String(value || '').toLowerCase().includes(query))));
      }, [distributorOrders, distributorOrderSearch, distributorOrderDate]);
      const distributorOutstanding = useMemo(() => distributors.map(distributor => {
        const invoiceDue = distributorOrders.filter(order => order.distributorId === distributor.id && order.status !== 'Cancelled').reduce((sum, order) => sum + (Number(order.remaining)||0), 0);
        const directRecovery = distributorPayments.filter(payment => payment.distributorId === distributor.id).reduce((sum, payment) => sum + (Number(payment.amount)||0), 0);
        const balance = (Number(distributor.openingBalance)||0) + invoiceDue - directRecovery;
        return { distributor, balance, openOrders:distributorOrders.filter(order => order.distributorId === distributor.id && order.status !== 'Cancelled' && Number(order.remaining)>0) };
      }), [distributors, distributorOrders, distributorPayments]);
      const selectedDistributorDue = useMemo(() => distributorOutstanding.find(row => row.distributor.id === distributorPayDistributorId) || null, [distributorOutstanding, distributorPayDistributorId]);
      const handleReceiveDistributorRecovery = (e) => {
        e.preventDefault();
        const selected = selectedDistributorDue;
        const amount = Number(distributorPayAmount);
        if (!selected || amount <= 0) return triggerToast('Select distributor and valid recovery amount.', 'error');
        const stamp = new Date().toISOString();
        let left = amount;
        const targetOrders = distributorPayInvoiceId ? selected.openOrders.filter(order => order.invoice === distributorPayInvoiceId || order.id === distributorPayInvoiceId) : selected.openOrders;
        const payment = { id:createSequenceId('DRC', distributorPayments), distributorId:selected.distributor.id, distributorName:selected.distributor.companyName, amount, paymentMethod:distributorPayMethod, collectionMode:distributorPayMethod, notes:distributorPayNotes, date:checkinDate, time:formatReceiptTime(stamp), previousBalance:selected.balance, newBalance:calculateLedgerBalance(selected.balance,0,amount), user:currentUser.user, createdAt:stamp, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false };
        setDistributorPayments(prev => [...prev, payment]);
        if (targetOrders.length) {
          setDistributorOrders(prev => prev.map(order => {
            if (!targetOrders.some(target => target.id === order.id) || left <= 0) return order;
            const before = Number(order.remaining)||0;
            const applied = Math.min(before, left);
            left -= applied;
            const nextRemaining = Math.max(0, before-applied);
            return { ...order, paid:(Number(order.paid)||0)+applied, remaining:nextRemaining, paymentStatus:nextRemaining<=0?'Paid':'Partially Paid', paymentHistory:[...(Array.isArray(order.paymentHistory)?order.paymentHistory:[]), { id:`DSP-${Date.now()}-${order.id}`, date:checkinDate, time:formatReceiptTime(stamp), createdAt:stamp, amount:applied, method:distributorPayMethod, user:currentUser.user, note:distributorPayNotes || 'Distributor recovery', remainingAfter:nextRemaining, initialPayment:false }] };
          }));
        }
        handlePrintInvoice({ id:payment.id, receiptTitle:'CASH DEPOSIT SLIP', date:checkinDate, saleTime:formatReceiptTime(stamp), customerName:selected.distributor.companyName, customerPhone:selected.distributor.mobile, customerType:'Distributor', items:[{ name:'Distributor Recovery / Deposit', qty:1, rate:amount, amount }], subtotal:0, discount:0, total:0, previousBalance:selected.balance, depositAmount:amount, paidAmount:amount, cashReceived:amount, changeDue:0, newBalance:payment.newBalance, paymentMode:distributorPayMethod, paymentStatusLabel:payment.newBalance<=0?'PAID':'PARTIAL', staff:currentUser.user }, { forcePreview:true });
        setDistributorPayAmount(''); setDistributorPayNotes(''); setDistributorPayInvoiceId(''); setDistributorLedgerId(selected.distributor.id);
        recordActivity('Distributor recovery', 'Distribution', `${selected.distributor.companyName}: Rs. ${amount}`);
      };
      const distributorLedgerRows = useMemo(() => {
        if (!distributorLedgerId) return [];
        const distributor = distributors.find(row => row.id === distributorLedgerId);
        let balance = Number(distributor?.openingBalance)||0;
        const rows = [];
        if (balance) rows.push({ date:'Opening', time:'', type:'Opening Balance', detail:'Distributor opening balance', method:'Opening', debit:balance, credit:0, balance });
        distributorOrders.filter(order => order.distributorId === distributorLedgerId && order.status !== 'Cancelled').sort((a,b)=>String(a.createdAt||a.date).localeCompare(String(b.createdAt||b.date))).forEach(order => {
          balance += Number(order.total)||0;
          rows.push({ date:order.date, time:order.saleTime||'', type:'Distributor Invoice', detail:`${order.invoice} - ${getDistributorOrderItems(order).map(item=>`${item.qty} ${item.unit||'Pack'} ${item.productName}`).join(', ')}`, method:order.paymentMethod||order.collectionMode||'Credit', debit:Number(order.total)||0, credit:0, balance });
          (Array.isArray(order.paymentHistory)?order.paymentHistory:[]).forEach(payment => { balance -= Number(payment.amount)||0; rows.push({ date:payment.date||order.date, time:payment.time||'', type:'Invoice Payment', detail:`${order.invoice} - ${payment.note||'Payment'}`, method:payment.method||'', debit:0, credit:Number(payment.amount)||0, balance }); });
        });
        distributorPayments.filter(payment => payment.distributorId === distributorLedgerId).sort((a,b)=>String(a.createdAt||a.date).localeCompare(String(b.createdAt||b.date))).forEach(payment => { balance -= Number(payment.amount)||0; rows.push({ date:payment.date, time:payment.time||'', type:'Recovery', detail:payment.notes || payment.id, method:payment.paymentMethod, debit:0, credit:Number(payment.amount)||0, balance }); });
        return rows.sort((a,b)=>String(a.date==='Opening'?'0000-00-00':a.date).localeCompare(String(b.date==='Opening'?'0000-00-00':b.date)) || String(a.time||'').localeCompare(String(b.time||'')));
      }, [distributorLedgerId, distributors, distributorOrders, distributorPayments]);

      const resetWholesaleForm = () => { setWholesaleEditingId(''); setWholesaleForm({ businessName:'', ownerName:'', mobile:'', whatsapp:'', businessType:'Shop', address:'', area:'', map:'', paymentType:'Cash', creditLimit:0, status:'Active', notes:'' }); };
      const handleSaveWholesaleCustomer = (e) => {
        e.preventDefault();
        if (!wholesaleForm.businessName.trim() || !wholesaleForm.mobile.trim()) return triggerToast('Business Name and Mobile are required.', 'error');
        if (wholesaleEditingId) setWholesaleCustomers(prev => prev.map(c => c.id === wholesaleEditingId ? { ...c, ...wholesaleForm } : c));
        else setWholesaleCustomers(prev => [...prev, { ...wholesaleForm, id:createSequenceId('SHP', prev), createdAt:new Date().toISOString(), updatedAt:new Date().toISOString(), deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false }]);
        resetWholesaleForm(); triggerToast('Wholesale customer saved.', 'success');
      };
      const editWholesaleCustomer = (shop) => { setWholesaleEditingId(shop.id); setWholesaleForm({ ...wholesaleForm, ...shop }); };
      const deleteWholesaleCustomer = (id) => {
        const shop = wholesaleCustomers.find(c => c.id === id);
        const linkedOrders = wholesaleOrders.filter(o => o.shopId === id);
        if (!shop) return;
        triggerConfirmModal('Final Delete Wholesale Shop', `${shop.businessName} and ${linkedOrders.length} linked order(s) will be permanently deleted on every device.`, 'danger', () => {
          queuePermanentDelete('wholesaleShops', shop, 'Admin deleted wholesale shop');
          linkedOrders.forEach(order => queuePermanentDelete('wholesaleOrders', order, 'Admin deleted linked wholesale shop'));
          setWholesaleCustomers(prev => prev.filter(c => c.id !== id));
          setWholesaleOrders(prev => prev.filter(o => o.shopId !== id));
          recordActivity('Permanent Delete', 'Wholesale Register', `${shop.businessName} and ${linkedOrders.length} linked order(s)`);
          triggerToast('Wholesale shop permanently deleted.', 'success');
        });
      };
      const wholesaleLineDraft = useMemo(() => {
        const quantity = Math.max(0, Number(wholesaleOrderForm.qty) || 0);
        const freeQty = Math.max(0, Number(wholesaleOrderForm.freeQty) || 0);
        const rate = Math.max(0, Number(wholesaleOrderForm.rate) || 0);
        const gross = quantity * rate;
        return { quantity, freeQty, deliveredQty:quantity + freeQty, rate, gross };
      }, [wholesaleOrderForm.qty, wholesaleOrderForm.freeQty, wholesaleOrderForm.rate]);

      const wholesaleCartTotals = useMemo(() => {
        const gross = wholesaleCart.reduce((sum, item) => sum + (Number(item.gross) || 0), 0);
        const rawDiscount = Math.max(0, Number(wholesaleOrderForm.discount) || 0);
        const discount = wholesaleDiscountMode === '%' ? Math.min(gross, (gross * Math.min(rawDiscount, 100)) / 100) : Math.min(gross, rawDiscount);
        const total = gross - discount;
        const paidInput = Math.min(total, Math.max(0, Number(wholesaleOrderForm.paid) || 0));
        const paid = ['Spot Cash','Online'].includes(wholesaleOrderForm.paymentMethod) ? total : paidInput;
        return { gross, discount, total, paid, remaining:total-paid };
      }, [wholesaleCart, wholesaleOrderForm.discount, wholesaleOrderForm.paid, wholesaleOrderForm.paymentMethod, wholesaleDiscountMode]);
      const wholesaleDraftTotals = wholesaleCartTotals;

      const handleAddWholesaleCartItem = () => {
        const product = products.find(p => p.id === wholesaleOrderForm.productId);
        const qty = Number(wholesaleOrderForm.qty) || 0;
        const freeQty = Math.max(0, Number(wholesaleOrderForm.freeQty) || 0);
        const rate = Number(wholesaleOrderForm.rate) || 0;
        const unit = wholesaleOrderForm.unit || 'Pack';
        if (!product || qty <= 0 || rate <= 0) return triggerToast('Product, quantity aur rate sahi enter karein.', 'error');
        const stockKey = inventoryKey(product.id, unit);
        if (!Object.prototype.hasOwnProperty.call(inventoryOpening, stockKey) && !inventoryMovements.some(m => m.productId === product.id && (m.unit || 'Pack') === unit)) return triggerToast(`Set opening stock for ${product.name} ${unit} in Inventory first.`, 'error');
        const draftItems = [...wholesaleCart, { id:`WLI-${Date.now()}`, productId:product.id, productName:product.name, unit, qty, paidQty:qty, freeQty, rate, gross:qty * rate }];
        if (!hasStock(draftItems.map(item => ({ id:item.productId, unit:item.unit, qty:getLineDeliveredQty(item) })))) return;
        setWholesaleCart(draftItems);
        setWholesaleOrderForm(prev => ({ ...prev, qty:1, freeQty:0, rate:getUnitPrice(product, unit), paid:['Spot Cash','Online'].includes(prev.paymentMethod) ? 0 : prev.paid }));
        triggerToast(`${product.name} added to wholesale invoice.`, 'success');
      };

      const handleRemoveWholesaleCartItem = (lineId) => {
        setWholesaleCart(prev => prev.filter(item => item.id !== lineId));
      };

      const handleWholesaleCartQty = (lineId, change) => {
        setWholesaleCart(prev => prev.map(item => {
          if (item.id !== lineId) return item;
          const qty = Math.max(1, (Number(item.qty) || 1) + change);
          return { ...item, qty, gross:qty * (Number(item.rate) || 0) };
        }));
      };

      const handleSaveWholesaleOrder = (e) => {
        e.preventDefault();
        const shop = wholesaleCustomers.find(c => c.id === wholesaleOrderForm.shopId);
        if (!shop) return triggerToast('Select wholesale shop/customer.', 'error');
        const currentProduct = products.find(p => p.id === wholesaleOrderForm.productId);
        const inlineQty = Number(wholesaleOrderForm.qty) || 0;
        const inlineRate = Number(wholesaleOrderForm.rate) || 0;
        const inlineFreeQty = Math.max(0, Number(wholesaleOrderForm.freeQty) || 0);
        const effectiveCart = wholesaleCart.length > 0 ? wholesaleCart : (currentProduct && inlineQty > 0 && inlineRate > 0 ? [{ id:`WLI-${Date.now()}`, productId:currentProduct.id, productName:currentProduct.name, unit:wholesaleOrderForm.unit || 'Pack', qty:inlineQty, paidQty:inlineQty, freeQty:inlineFreeQty, rate:inlineRate, gross:inlineQty * inlineRate }] : []);
        if (effectiveCart.length === 0) return triggerToast('Add at least one product to this wholesale order.', 'error');
        if (!hasStock(effectiveCart.map(item => ({ id:item.productId, unit:item.unit, qty:getLineDeliveredQty(item) })))) return;
        const gross = effectiveCart.reduce((sum,item)=>sum+(Number(item.gross)||0),0);
        const rawDiscount = Math.max(0, Number(wholesaleOrderForm.discount) || 0);
        const discount = wholesaleDiscountMode === '%' ? Math.min(gross, (gross * Math.min(rawDiscount, 100)) / 100) : Math.min(gross, rawDiscount);
        const total = gross - discount;
        const paidInput = Math.min(total, Math.max(0, Number(wholesaleOrderForm.paid) || 0));
        const paid = ['Spot Cash','Online'].includes(wholesaleOrderForm.paymentMethod) ? total : paidInput;
        const previousDue = wholesaleOrders.filter(o => o.shopId === shop.id && o.status !== 'Cancelled').reduce((sum,o) => sum + (Number(o.remaining)||0), 0);
        if (['Spot Cash','Online'].includes(wholesaleOrderForm.paymentMethod) && total - paid > 0) return triggerToast(`${wholesaleOrderForm.paymentMethod} order ke liye full Paid Amount enter karein.`, 'error');
        if (wholesaleOrderForm.paymentMethod === 'Credit' && Number(shop.creditLimit) > 0 && previousDue + (total-paid) > Number(shop.creditLimit)) return triggerToast(`Credit limit exceeded. Available credit: Rs. ${Math.max(0, Number(shop.creditLimit)-previousDue).toLocaleString()}.`, 'error');
        const nextWholesaleNo = wholesaleOrders.reduce((max, order) => {
          const match = String(order.invoice || order.id || '').toLowerCase().match(/^nw(\d+)$/);
          return Math.max(max, match ? Number(match[1]) : 0);
        }, 0) + 1;
        const invoice = `nw${String(nextWholesaleNo).padStart(3,'0')}`;
        const newShopBalance = calcLedgerBalance(previousDue, total, paid);
        const orderStamp = new Date().toISOString();
        const savedOrder = { ...wholesaleOrderForm, id:invoice, invoice, date:checkinDate, saleTime:formatReceiptTime(orderStamp), shopName:shop.businessName, productName:effectiveCart.map(item=>item.productName).join(', '), items:effectiveCart, itemCount:effectiveCart.length, gross, discount, total, paid, paidAmount:paid, previousBalance:previousDue, newBalance:newShopBalance, remaining:total-paid, paymentStatus:newShopBalance <= 0 ? 'Paid' : paid > 0 ? 'Partially Paid' : 'Unpaid', collectionMode:wholesaleOrderForm.paymentMethod, paymentHistory:paid>0?[{ id:`WSP-${Date.now()}`, date:checkinDate, time:formatReceiptTime(orderStamp), createdAt:orderStamp, amount:paid, method:wholesaleOrderForm.paymentMethod, user:currentUser.user, note:'Initial invoice payment', initialPayment:true, remainingAfter:total-paid, accountPreviousBalance:previousDue, accountBalanceAfter:newShopBalance }]:[], createdAt:orderStamp, user:currentUser.user };
        setWholesaleOrders(prev => [...prev, savedOrder]);
        recordActivity('Order added', 'Wholesale Orders', `${invoice} - ${shop.businessName} - Rs. ${total}`);
        setWholesaleCart([]);
        setWholesaleOrderForm({ shopId:'', productId:'prod-500ml', unit:'Pack', qty:1, freeQty:0, rate:getUnitPrice(products.find(p=>p.id==='prod-500ml'),'Pack') || 25, discount:0, paid:0, status:'Pending', paymentMethod:'Spot Cash' });
        triggerToast(`Wholesale order ${invoice} saved.`, 'success');
        setTimeout(() => handlePrintInvoice({ id:invoice, date:checkinDate, saleTime:formatReceiptTime(orderStamp), createdAt:orderStamp, customerName:shop.businessName, customerPhone:shop.mobile, customerType:'Wholesale Shop', isWholesale:true, items:effectiveCart.map(item => ({ name:`${item.productName} (${item.unit || 'Pack'})${getSchemeFreeQty(item)>0?` - Free ${getSchemeFreeQty(item)}`:''}`, qty:getSchemeFreeQty(item)>0?`${getLinePaidQty(item)}+${getSchemeFreeQty(item)}F`:getLinePaidQty(item), paidQty:getLinePaidQty(item), freeQty:getSchemeFreeQty(item), rate:item.rate, amount:getLineRevenue(item,item.rate) })), subtotal:gross, discount, total, previousBalance:previousDue, paidAmount:paid, newBalance:newShopBalance, cashReceived:paid, changeDue:0, paymentMode:wholesaleOrderForm.paymentMethod === 'Online' ? 'JazzCash / Bank' : wholesaleOrderForm.paymentMethod, paymentStatusLabel:newShopBalance <= 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID', paymentMethod:wholesaleOrderForm.paymentMethod, staff:currentUser.user }), 80);
      };

      const wholesaleClosingTotals = useMemo(() => {
        const summary = businessCalculationEngine.summarizeRange(checkinDate, checkinDate);
        return { online:summary.wholesaleOnline, cash:summary.wholesaleCash, credit:summary.wholesaleCredit, sales:summary.wholesaleSales };
      }, [businessCalculationEngine, checkinDate]);

      const handleWholesaleStatusChange = (order, nextStatus) => {
        if (!order || nextStatus === order.status) return;
        triggerConfirmModal('Confirm Delivery Status', `Change ${order.invoice} from ${order.status} to ${nextStatus}?`, nextStatus === 'Cancelled' ? 'danger' : 'info', () => {
          setWholesaleOrders(prev => prev.map(item => item.id === order.id ? { ...item, status:nextStatus, statusUpdatedAt:new Date().toISOString(), statusUpdatedBy:currentUser.user } : item));
          triggerToast(`${order.invoice} status saved as ${nextStatus}.`, 'success');
        });
      };

      const handleWholesaleReceivePayment = (order) => {
        if (!order || Number(order.remaining) <= 0) return triggerToast('This invoice is already fully paid.', 'info');
        const entered = window.prompt(`Receive payment for ${order.invoice}\nRemaining: Rs. ${Number(order.remaining).toLocaleString()}\nEnter received amount:`);
        if (entered === null) return;
        const amount = Number(entered);
        if (!Number.isFinite(amount) || amount <= 0) return triggerToast('Enter a valid amount.', 'error');
        const methodInput = window.prompt('Payment method? Type Cash or Online:', 'Cash');
        if (methodInput === null) return;
        const method = String(methodInput).toLowerCase().includes('online') ? 'Online' : 'Counter Cash';
        setWholesaleOrders(prev => prev.map(item => {
          if (item.id !== order.id) return item;
          const previousBalance = Number(item.newBalance ?? item.remaining ?? 0);
          const nextRemaining = previousBalance - amount;
          const payStamp = new Date().toISOString();
          return { ...item, paid:(Number(item.paid)||0)+amount, remaining:nextRemaining, newBalance:nextRemaining, paymentStatus:nextRemaining <= 0 ? 'Paid' : 'Partially Paid', paymentHistory:[...(Array.isArray(item.paymentHistory)?item.paymentHistory:[]),{ id:`WSP-${Date.now()}`, date:getLocalISODate(), time:formatReceiptTime(payStamp), createdAt:payStamp, amount, method, user:currentUser.user, accountPreviousBalance:previousBalance, accountBalanceAfter:nextRemaining, remainingAfter:nextRemaining }] };
        }));
        triggerToast(`Rs. ${amount.toLocaleString()} received for ${order.invoice}.`, 'success');
      };

      const buildWholesaleInvoiceCopy = (order) => {
        const items = getWholesaleOrderItems(order);
        const shop = wholesaleCustomers.find(item => item.id === order.shopId);
        return { id:order.invoice, date:order.date, saleTime:order.createdAt ? formatReceiptTime(order.createdAt) : (order.saleTime || '--:--'), customerName:order.shopName, customerPhone:shop?.mobile || '', customerType:'Wholesale Shop', isWholesale:true, items:items.map(item => ({ name:`${item.productName || products.find(p => p.id === (item.productId || item.id))?.name || 'Product'} (${item.unit || 'Pack'})${getSchemeFreeQty(item)>0?` - Free ${getSchemeFreeQty(item)}`:''}`, qty:getSchemeFreeQty(item)>0?`${getLinePaidQty(item)}+${getSchemeFreeQty(item)}F`:getLinePaidQty(item), paidQty:getLinePaidQty(item), freeQty:getSchemeFreeQty(item), rate:item.rate, amount:item.gross ?? getLineRevenue(item,item.rate) })), subtotal:order.gross ?? items.reduce((sum,item)=>sum+(Number(item.gross)||0),0), discount:order.discount||0, total:order.total, previousBalance:order.previousBalance || 0, paidAmount:order.paidAmount ?? order.paid, newBalance:order.newBalance ?? order.remaining, cashReceived:order.paid, changeDue:0, paymentMode:order.paymentMethod || order.collectionMode || 'Credit Account', paymentStatusLabel:order.paymentStatus === 'Paid' ? 'PAID' : order.paymentStatus === 'Partially Paid' ? 'PARTIAL' : 'UNPAID', paymentMethod:order.paymentMethod || order.collectionMode || 'Credit Account', staff:order.user };
      };
      const printWholesaleInvoice = (order, options = {}) => handlePrintInvoice(buildWholesaleInvoiceCopy(order), { ...options, reprint:options.reprint || options.mode === 'print' });

      const filteredWholesaleCustomers = useMemo(() => {
        const q = wholesaleSearch.toLowerCase().trim();
        return wholesaleCustomers.filter(c => !q || [c.businessName,c.mobile,c.area,c.businessType].some(v => String(v||'').toLowerCase().includes(q)));
      }, [wholesaleCustomers, wholesaleSearch]);

      const filteredWholesaleOrders = useMemo(() => {
        const q = wholesaleOrderSearch.toLowerCase().trim();
        return visibleWholesaleOrders.filter(o => o.date === wholesaleOrderDate && (wholesaleOrderStatusFilter === 'All' || o.status === wholesaleOrderStatusFilter) && (!q || [o.invoice,o.shopName,o.productName].some(v => String(v||'').toLowerCase().includes(q))));
      }, [visibleWholesaleOrders, wholesaleOrderSearch, wholesaleOrderStatusFilter, wholesaleOrderDate]);

      const wholesalePaymentLedger = useMemo(() => visibleWholesaleOrders.flatMap(order => {
        const history = Array.isArray(order.paymentHistory) ? order.paymentHistory : [];
        return history.filter(payment => payment.date === wholesalePaymentDate && canViewStaffRecord(payment.user || order.user || order.staff)).map(payment => ({ ...payment, invoice:order.invoice, shopName:order.shopName, orderTotal:Number(order.total)||0, remaining:Number(payment.accountBalanceAfter ?? order.newBalance ?? order.remaining)||0 }));
      }).sort((a,b) => String(b.id||'').localeCompare(String(a.id||''))), [visibleWholesaleOrders, wholesalePaymentDate, isStaffSession, currentUser?.user]);

      const matchedCounterProducts = useMemo(() => {
        if (!counterSearchQuery.trim()) return [];
        return products.filter(p => (p.status || (p.active === false ? 'Inactive' : 'Active')) === 'Active' && (
          p.name.toLowerCase().includes(counterSearchQuery.toLowerCase()) ||
          p.id.toLowerCase().includes(counterSearchQuery.toLowerCase())
        ));
      }, [counterSearchQuery, products]);

      const updateCompanySetting = (key, value) => {
        const stamp = new Date().toISOString();
        setCompanySettings(prev => ({ ...DEFAULT_COMPANY_SETTINGS, ...(prev || {}), [key]:value, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false }));
        zahiStorage.setItem('neer_company_settings_stamp', stamp);
      };
      const updatePrintSetting = (key, value) => {
        const stamp = new Date().toISOString();
        if (key === 'fontSize') value = Math.max(6, Math.min(24, Number(value) || 12));
        setPrintSettings(prev => ({ ...DEFAULT_PRINT_SETTINGS, ...(prev || {}), [key]:value, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false }));
        zahiStorage.setItem('neer_print_settings_stamp', stamp);
      };
      const saveCompanySettingsNow = () => {
        const stamp = new Date().toISOString();
        const next = { ...DEFAULT_COMPANY_SETTINGS, ...(companySettings || {}), updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false };
        zahiStorage.setItem('neer_company_settings', JSON.stringify(next));
        zahiStorage.setItem('neer_company_settings_stamp', stamp);
        setCompanySettings(next);
        triggerToast('Company settings saved permanently.', 'success');
      };
      const savePrintSettingsNow = () => {
        const stamp = new Date().toISOString();
        const next = {
          ...DEFAULT_PRINT_SETTINGS,
          ...(printSettings || {}),
          showQR:Boolean(printSettings?.showQr || printSettings?.showQR),
          qrImage:printSettings?.paymentQr || printSettings?.qrImage || '',
          selectedLogo:companySettings?.logo || printSettings?.selectedLogo || '',
          defaultPrinter:printSettings?.printerName || printSettings?.defaultPrinter || '',
          receiptTemplate:printSettings?.template || printSettings?.receiptTemplate || 'Professional Thermal',
          headerLine1On:printSettings?.showHeaderLine1 !== false,
          headerLine2On:printSettings?.showHeaderLine2 !== false,
          footerLine1On:printSettings?.showFooterLine1 !== false,
          footerLine2On:printSettings?.showFooterLine2 !== false,
          footerLine3On:printSettings?.showFooterLine3 !== false,
          headerLine1Font:printSettings?.headerLine1FontSize || printSettings?.headerLine1Font || 14,
          headerLine2Font:printSettings?.headerLine2FontSize || printSettings?.headerLine2Font || 10,
          footerLine1Font:printSettings?.footerLine1FontSize || printSettings?.footerLine1Font || 8,
          footerLine2Font:printSettings?.footerLine2FontSize || printSettings?.footerLine2Font || 9,
          footerLine3Font:printSettings?.footerLine3FontSize || printSettings?.footerLine3Font || 9,
          previousBalance:printSettings?.showPreviousBalance !== false,
          updatedAt:stamp,
          deviceId:getCloudDeviceId(),
          syncStatus:'pending',
          deleted:false
        };
        zahiStorage.setItem('neer_print_settings', JSON.stringify(next));
        zahiStorage.setItem('neer_print_settings_stamp', stamp);
        setPrintSettings(next);
        triggerToast('Printer settings saved permanently.', 'success');
      };
      const resetPrinterSettingsNow = () => {
        const stamp = new Date().toISOString();
        const next = { ...DEFAULT_PRINT_SETTINGS, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false };
        zahiStorage.setItem('neer_print_settings', JSON.stringify(next));
        zahiStorage.setItem('neer_print_settings_stamp', stamp);
        setPrintSettings(next);
        triggerToast('Printer settings reset to default.', 'info');
      };
      const handleImageUploadSetting = (file, target, key) => {
        if (!file) return;
        if (!String(file.type || '').startsWith('image/')) return triggerToast('Please select a valid image file.', 'error');
        if (file.size > 900000) return triggerToast('Image is too large. Please use a smaller logo/QR image.', 'error');
        const reader = new FileReader();
        reader.onload = event => {
          const dataUrl = event.target?.result || '';
          if (!dataUrl) return triggerToast('Image upload failed.', 'error');
          if (target === 'company') updateCompanySetting(key, dataUrl);
          if (target === 'print') updatePrintSetting(key, dataUrl);
          triggerToast('Image loaded. Click Save Company Settings or Save Logo / QR to keep it permanently.', 'success');
        };
        reader.onerror = () => triggerToast('Image upload failed.', 'error');
        reader.readAsDataURL(file);
      };
      const updateCategoryList = (key, text) => {
        const values = String(text || '').split('\n').map(item => item.trim()).filter(Boolean);
        const stamp = new Date().toISOString();
        setCategorySettings(prev => ({ ...DEFAULT_CATEGORY_SETTINGS, ...(prev || {}), [key]: values.length ? values : DEFAULT_CATEGORY_SETTINGS[key], updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending', deleted:false }));
        zahiStorage.setItem('neer_category_settings_stamp', stamp);
      };
      const updateDeviceRecord = (deviceId, patch) => {
        const changesRoleOrType = Object.prototype.hasOwnProperty.call(patch || {}, 'role') || Object.prototype.hasOwnProperty.call(patch || {}, 'type');
        if (changesRoleOrType && !canManageDevices) return triggerToast('Only Master/Admin can assign device type or role.', 'error');
        if (!canManageDevices && deviceId !== currentDeviceId) return triggerToast('Only Master/Admin can edit other devices.', 'error');
        const stamp = new Date().toISOString();
        setDevices(prev => (Array.isArray(prev) ? prev : []).map(device => {
          if (device.id !== deviceId) return device;
          const nextRole = patch.role === 'Master' ? 'Master' : (patch.role || device.role || 'Worker');
          return { ...device, ...patch, role: nextRole, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending' };
        }).map(device => patch.role === 'Master' ? { ...device, role: device.id === deviceId ? 'Master' : (device.role === 'Master' ? 'Worker' : device.role) } : device));
      };
      const editDeviceDetails = (device) => {
        if (!canManageDevices) return triggerToast('Only Master/Admin can edit devices.', 'error');
        const name = window.prompt('Device Name:', device.name || '');
        if (name === null) return;
        const type = window.prompt(`Device Type:\n${DEVICE_TYPES.join(', ')}`, device.type || 'Other');
        if (type === null) return;
        const role = window.prompt(`Device Role:\n${DEVICE_ROLES.join(', ')}`, device.role || 'Worker');
        if (role === null) return;
        const safeType = DEVICE_TYPES.includes(type) ? type : 'Other';
        const safeRole = DEVICE_ROLES.includes(role) ? role : 'Worker';
        updateDeviceRecord(device.id, { name:name.trim() || device.name, type:safeType, role:safeRole });
        recordActivity('Device edited', 'Device Management', `${device.id} · ${safeType} · ${safeRole}`);
        triggerToast('Device details updated.', 'success');
      };
      const transferMasterDevice = (deviceId) => {
        if (!canManageDevices) return triggerToast('Only Master/Admin can transfer Master device.', 'error');
        const stamp = new Date().toISOString();
        setDevices(prev => (Array.isArray(prev) ? prev : []).map(device => ({ ...device, role: device.id === deviceId ? 'Master' : (device.role === 'Master' ? 'Worker' : device.role), approved: device.id === deviceId ? true : device.approved, disabled:device.id === deviceId ? false : device.disabled, approvalStatus: device.id === deviceId ? 'Approved' : (device.approvalStatus || (device.approved === false ? 'Pending Approval' : 'Approved')), approvedBy:device.id === deviceId ? currentUser?.user : device.approvedBy, approvedAt:device.id === deviceId ? stamp : device.approvedAt, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending' })));
        recordActivity('Master transferred', 'Device Management', deviceId);
        triggerToast('Master device updated.', 'success');
      };
      const registerThisDevice = () => {
        let id = getCloudDeviceId();
        const blockedRecord = (Array.isArray(devices) ? devices : []).find(device => device.id === id && (device.removed || device.deleted));
        if (getPermanentTombstone('devices', id) || blockedRecord) id = rotateCloudDeviceId();
        const existing = (Array.isArray(devices) ? devices : []).find(device => device.id === id);
        const activeDevices = (Array.isArray(devices) ? devices : []).filter(device => device.deleted !== true);
        setDeviceRegistrationName(existing?.name || `Device ${activeDevices.length + 1}`);
        setDeviceRegistrationType(DEVICE_TYPES.includes(existing?.type) ? existing.type : 'Office PC');
        setDeviceRegistrationRole(existing?.role || (activeDevices.length === 0 ? 'Master' : 'Worker'));
        setDeviceRegistrationOpen(true);
      };
      const saveThisDeviceRegistration = () => {
        const id = getCloudDeviceId();
        const stamp = new Date().toISOString();
        setDevices(prev => {
          const list = Array.isArray(prev) ? prev : [];
          const existing = list.find(device => device.id === id);
          const activeDevices = list.filter(device => device.deleted !== true);
          const isFirstDevice = activeDevices.length === 0;
          if (existing) {
            const nextRole = canManageDevices ? deviceRegistrationRole : (existing.role || 'Worker');
            const updatedList = list.map(device => device.id === id ? {
              ...device,
              name:deviceRegistrationName.trim() || device.name || 'This Device',
              type:deviceRegistrationType,
              role:nextRole,
              requestedRole:deviceRegistrationRole,
              approvalStatus:existing.approvalStatus || (existing.approved === false ? 'Pending Approval' : 'Approved'),
              currentUser:currentUser?.user || 'Not logged in',
              lastLoginUser:currentUser?.user || existing.lastLoginUser || 'Not logged in',
              version:APP_VERSION,
              appVersion:APP_VERSION,
              lastSync:cloudLastSync || device.lastSync || '',
              updatedAt:stamp,
              deviceId:id,
              syncStatus:'pending',
              deleted:false
            } : device);
            return nextRole === 'Master' ? updatedList.map(device => device.id === id ? device : (device.role === 'Master' ? { ...device, role:'Worker', updatedAt:stamp, deviceId:id, syncStatus:'pending' } : device)) : updatedList;
          }
          return [...list, {
            id,
            name:deviceRegistrationName.trim() || `Device ${activeDevices.length + 1}`,
            type:deviceRegistrationType,
            role:isFirstDevice ? 'Master' : 'Worker',
            requestedRole:isFirstDevice ? 'Master' : deviceRegistrationRole,
            approved:isFirstDevice,
            approvalStatus:isFirstDevice ? 'Approved' : 'Pending Approval',
            currentUser:currentUser?.user || 'Not logged in',
            lastLoginUser:currentUser?.user || 'Not logged in',
            version:APP_VERSION,
            appVersion:APP_VERSION,
            registeredAt:stamp,
            updatedAt:stamp,
            lastSync:cloudLastSync || '',
            deviceId:id,
            syncStatus:'pending',
            deleted:false
          }];
        });
        recordActivity('Device registered', 'Device Management', id);
        setDeviceRegistrationOpen(false);
        triggerToast((Array.isArray(devices) ? devices : []).some(device => device.id === id) ? 'This device registration was updated.' : 'This device is registered and ready to sync.', 'success');
      };
      const setDeviceApproval = (deviceId, approved) => {
        if (!canManageDevices) return triggerToast('Only Master/Admin can approve devices.', 'error');
        const stamp = new Date().toISOString();
        setDevices(prev => (Array.isArray(prev) ? prev : []).map(device => {
          if (device.id !== deviceId) return device;
          if (device.role === 'Master' && approved === false) return device;
          return { ...device, approved, disabled:approved ? false : true, approvalStatus: approved ? 'Approved' : 'Rejected', approvedBy:approved ? currentUser?.user || 'Admin' : device.approvedBy, approvedAt:approved ? stamp : device.approvedAt, rejectedBy:approved ? device.rejectedBy : currentUser?.user || 'Admin', rejectedAt:approved ? device.rejectedAt : stamp, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'pending' };
        }));
        recordActivity('Device approval changed', 'Device Management', deviceId);
        triggerToast(approved ? 'Device approved.' : 'Device rejected.', 'success');
      };
      const setDeviceDisabled = (device, disabled) => {
        if (!canManageDevices) return triggerToast('Only Master/Admin can disable devices.', 'error');
        if (device.role === 'Master') return triggerToast('Transfer Master before disabling this device.', 'error');
        const stamp = new Date().toISOString();
        updateDeviceRecord(device.id, { disabled, disabledAt:disabled ? stamp : '', disabledBy:disabled ? currentUser?.user || 'Admin' : '', approvalStatus:disabled ? 'Disabled' : 'Approved', approved:disabled ? false : true });
        recordActivity(disabled ? 'Device disabled' : 'Device enabled', 'Device Management', device.id);
        triggerToast(disabled ? 'Device disabled and sync access stopped.' : 'Device enabled.', 'success');
      };
      const resetDeviceSession = (device) => {
        if (!canManageDevices) return triggerToast('Only Master/Admin can reset device sessions.', 'error');
        const stamp = new Date().toISOString();
        updateDeviceRecord(device.id, { sessionResetAt:stamp, sessionResetBy:currentUser?.user || 'Admin', currentUser:'Not logged in' });
        recordActivity('Device session reset', 'Device Management', device.id);
        triggerToast('Device session reset command sent.', 'success');
      };
      const forceLogoutDevice = (device) => {
        if (!canManageDevices) return triggerToast('Only Master/Admin can force logout devices.', 'error');
        const stamp = new Date().toISOString();
        updateDeviceRecord(device.id, { forceLogoutAt:stamp, forceLogoutBy:currentUser?.user || 'Admin', currentUser:'Not logged in' });
        recordActivity('Force logout', 'Device Management', device.id);
        triggerToast('Force logout command sent.', 'success');
      };
      const removeDevice = (device, permanent = false) => {
        if (!canManageDevices) return triggerToast('Only Master/Admin can remove devices.', 'error');
        if (device.role === 'Master') return triggerToast('Transfer Master before removing this device.', 'error');
        const action = permanent ? 'Delete Device' : 'Remove Device';
        triggerConfirmModal(action, `${device.name || device.id} must register again after this action. Continue?`, 'danger', () => {
          const stamp = new Date().toISOString();
          if (permanent) {
            queuePermanentDelete('devices', { ...device, updatedAt:stamp }, 'Admin deleted device registration');
            setDevices(prev => (Array.isArray(prev) ? prev : []).filter(row => row.id !== device.id));
          } else {
            updateDeviceRecord(device.id, { removed:true, removedAt:stamp, removedBy:currentUser?.user || 'Admin', disabled:true, approved:false, approvalStatus:'Removed', currentUser:'Not logged in' });
          }
          recordActivity(permanent ? 'Device deleted' : 'Device removed', 'Device Management', device.id);
          triggerToast(`${action} completed.`, 'success');
        });
      };
      const runAutoCleanRecycleBin = () => {
        if (currentUser?.role !== 'Admin') return triggerToast('Only Admin can clean Recycle Bin.', 'error');
        const cutoff = Date.now() - (30 * 24 * 60 * 60 * 1000);
        setRecycleBin(prev => (Array.isArray(prev) ? prev : []).filter(item => getTimeValue(item.deletedAt || item.createdAt) >= cutoff));
        triggerToast('Recycle Bin cleaned for records older than 30 days.', 'success');
      };

      const PRIMARY_NAV_ITEMS = [
        { id:'dashboard', section:'Dashboard', tab:'dashboard', label:'Dashboard', icon:'fa-chart-line' },
        { id:'daily-checkin', section:'Sales & Dispatch', tab:'daily-checkin', label:'Daily Route Sheet', icon:'fa-square-check' },
        { id:'dispatch', section:'Sales & Dispatch', tab:'dispatch', label:'Dispatch & Counter POS', icon:'fa-cash-register' },
        { id:'customers', section:'Customers', tab:'customers', label:'Customers', icon:'fa-users' },
        { id:'gallon-ledger', section:'Customers', tab:'gallon-ledger', label:'Empty Jars', icon:'fa-recycle' },
        { id:'wholesale', section:'Wholesale', tab:'wholesale', label:'Wholesale', icon:'fa-store', wholesaleSubTab:'register' },
        { id:'distribution', section:'Wholesale', tab:'distribution', label:'Distribution', icon:'fa-truck-fast' },
        { id:'inventory', section:'Inventory', tab:'inventory', label:'Inventory', icon:'fa-boxes-stacked' },
        { id:'store', section:'Store', tab:'store', label:'Store / Raw Material', icon:'fa-warehouse' },
        { id:'suppliers', section:'Store', tab:'suppliers', label:'Suppliers & Purchases', icon:'fa-truck-field' },
        { id:'ledger', section:'Accounts', tab:'ledger', label:'Payments / Ledger', icon:'fa-file-invoice-dollar' },
        { id:'monthly-bill', section:'Accounts', tab:'monthly-bill', label:'Mahana Bill', icon:'fa-file-invoice' },
        { id:'staff-cash-handovers', section:'Accounts', tab:'staff-cash-handovers', label:'Cash Sheet', icon:'fa-cash-register' },
        { id:'expenses', section:'Accounts', tab:'expenses', label:'Expenses', icon:'fa-money-bill-wave' },
        { id:'reports', section:'Reports', tab:'reports', label:'Reports', icon:'fa-chart-column' },
        { id:'products', section:'Settings', tab:'products', label:'Product Catalog', icon:'fa-tag' },
        { id:'staff-permissions', section:'Settings', tab:'staff', label:'Staff & Permissions', icon:'fa-users-gear', settingsSubTab:'staff-permissions', permission:'staff-management' },
        { id:'settings', section:'Settings', tab:'staff', label:'Settings', icon:'fa-gear', settingsSubTab:'company', permission:'settings' },
        { id:'danger-zone', section:'Admin', tab:'danger-zone', label:'Admin Control', icon:'fa-shield-halved' }
      ];
      const NAV_SECTIONS = ['Dashboard','Sales & Dispatch','Customers','Wholesale','Inventory','Store','Accounts','Reports','Settings','Admin'];
      const canOpenNavItem = (item) => isModuleEnabled(item.id) && canOpenTab(item.tab) && (!item.permission || hasPermission(item.permission));
      const isNavItemActive = (item) => {
        if (item.id === 'settings') return activeTab === 'staff' && settingsSubTab !== 'staff-permissions';
        if (item.id === 'staff-permissions') return activeTab === 'staff' && settingsSubTab === 'staff-permissions';
        return activeTab === item.tab;
      };
      const openNavItem = (item) => {
        if (!canOpenNavItem(item)) {
          triggerToast('Access Denied: this module is not enabled for your staff account.', 'error');
          return false;
        }
        if (item.settingsSubTab) setSettingsSubTab(item.settingsSubTab);
        if (item.wholesaleSubTab) setWholesaleSubTab(item.wholesaleSubTab);
        return openPermittedTab(item.tab);
      };
      const MOBILE_NAV_ITEMS = PRIMARY_NAV_ITEMS.filter(item => ['dashboard','daily-checkin','dispatch','customers','wholesale','ledger'].includes(item.id));
      const QUICK_ACTION_ITEMS = useMemo(() => {
        const navActions = PRIMARY_NAV_ITEMS.filter(canOpenNavItem).map(item => ({
          id:`nav-${item.id}`,
          label:item.label,
          icon:item.icon,
          description:`Open ${item.label}`,
          run:()=>openNavItem(item)
        }));
        const extras = [
          { id:'quick-new-sale', label:'New Sale', icon:'fa-cash-register', description:'Open Dispatch & Counter POS', run:()=>openNavItem(PRIMARY_NAV_ITEMS.find(item=>item.id==='dispatch')), hidden:!canOpenTab('dispatch') },
          { id:'quick-add-customer', label:'Add Customer', icon:'fa-user-plus', description:'Open Customers', run:()=>openNavItem(PRIMARY_NAV_ITEMS.find(item=>item.id==='customers')), hidden:!canOpenTab('customers') },
          { id:'quick-recovery', label:'Receive Payment', icon:'fa-hand-holding-dollar', description:'Open Payments / Ledger', run:()=>openNavItem(PRIMARY_NAV_ITEMS.find(item=>item.id==='ledger')), hidden:!canOpenTab('ledger') },
          { id:'quick-backup', label:'Backup Now', icon:'fa-download', description:'Download full JSON backup', run:handleExportBackup, hidden:!hasPermission('export') },
          { id:'quick-sync', label:'Sync Now', icon:'fa-cloud-arrow-up', description:'Manual Firebase sync', run:handleManualCloudSync, hidden:true }
        ].filter(item=>!item.hidden);
        const query = String(quickActionSearch || '').toLowerCase().trim();
        return [...extras, ...navActions].filter(item => !query || [item.label,item.description].some(value => String(value || '').toLowerCase().includes(query))).slice(0, 18);
      }, [quickActionSearch, currentUser, currentStaffAccount, activeTab, settingsSubTab, isCloudOnline, cloudLastSync]);
      useEffect(() => {
        const onKeyDown = (event) => {
          const key = String(event.key || '').toLowerCase();
          const ctrl = event.ctrlKey || event.metaKey;
          if (ctrl && key === 'k') { event.preventDefault(); setQuickActionOpen(true); return; }
          if (ctrl && key === 's') { event.preventDefault(); const form=document.querySelector('form'); if (form?.requestSubmit) form.requestSubmit(); else triggerToast('No save form is active.', 'info'); return; }
          if (ctrl && key === 'p') { event.preventDefault(); window.print(); return; }
          if (ctrl && key === 'f') { event.preventDefault(); const input=document.querySelector('[data-global-search="true"]'); if (input) { input.focus(); setGlobalSearchOpen(true); } else setQuickActionOpen(true); return; }
          if (ctrl && key === 'd') { event.preventDefault(); openPermittedTab('dashboard'); return; }
          if (key === 'escape') { setQuickActionOpen(false); setGlobalSearchOpen(false); }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
      }, [currentUser, currentStaffAccount, quickActionSearch, activeTab, settingsSubTab]);
      const handleGlobalSearchOpen = (result) => {
        if (result.tab === 'wholesale') setWholesaleSubTab('register');
        if (result.tab === 'wholesale-orders') setWholesaleSubTab('orders');
        if (openPermittedTab(result.tab)) {
          if (result.tab === 'danger-zone') { setDangerSubTab('reprint-invoice'); setReprintSearchQuery(result.id); }
          if (result.tab === 'customers') setCustSearch(result.title);
          if (result.tab === 'gallon-ledger') setGallonSearchQuery(result.title);
          if (result.mode === 'customer-ledger') { setLedgerLookupId(result.id); setWholesaleLedgerShopId(''); }
          if (result.mode === 'wholesale-ledger') { setWholesaleLedgerShopId(result.id); setLedgerLookupId(''); }
          if (result.tab === 'wholesale') setWholesaleSearch(result.title);
          if (result.tab === 'suppliers') setSupplierSearch(result.title);
          if (result.tab === 'wholesale-orders') setWholesaleOrderSearch(result.title);
        }
        setGlobalSearchOpen(false);
      };

      // ===== Zahi helpers: khata, monthly bill, WhatsApp, print =====
      const zxRs = (n) => `Rs ${Math.round(Number(n) || 0).toLocaleString()}`;
      const zxPhoneIntl = (phone) => { let d = String(phone || '').replace(/\D/g, ''); if (d.startsWith('0')) d = `92${d.slice(1)}`; else if (d.length === 10 && d.startsWith('3')) d = `92${d}`; return d; };
      const zxMonthLabel = (ym) => { try { return new Date(`${ym}-15T12:00:00`).toLocaleDateString('en-GB', { month:'long', year:'numeric' }); } catch (error) { return ym; } };
      const zxPlantName = () => companySettings?.companyName || 'Neer Drinking Water';
      const zxAllOrders = () => { const seen = new Set(); return [...orders, ...archivedOrders].filter(o => { if (!o || o.deleted === true || seen.has(o.id)) return false; seen.add(o.id); return true; }); };
      const zxCustomerMonth = (customerId, ym, allOrders) => {
        const list = (allOrders || zxAllOrders()).filter(o => o.customerId === customerId && String(o.date || '').startsWith(ym) && o.status !== 'Cancelled');
        return {
          orders: list,
          bottles: list.reduce((sum, o) => sum + (Number(o.qty) || 0) + (Number(o.freeQty) || 0), 0),
          bill: list.reduce((sum, o) => sum + (Number(o.totalBill) || 0), 0),
          deliveries: list.length
        };
      };
      const zxBillMessage = (customer, ym, month) => [
        `*${zxPlantName()}*`,
        `Assalam o Alaikum ${customer.name},`,
        `${zxMonthLabel(ym)} ka hisaab:`,
        `Bottles: ${month.bottles}  (${month.deliveries} delivery)`,
        `Is mahine ka bill: ${zxRs(month.bill)}`,
        `Kul baqi raqam: ${zxRs(Math.max(0, Number(customer.creditBalance) || 0))}`,
        `Khali bottles aap ke paas: ${Number(customer.emptyGallons) || 0}`,
        Number(customer.securityDeposit) > 0 ? `Guarantee jama: ${zxRs(customer.securityDeposit)}` : '',
        companySettings?.phone ? `Rabta: ${companySettings.phone}` : '',
        'Shukriya!'
      ].filter(Boolean).join('\n');
      const zxSendWhatsApp = (phone, text) => {
        const number = zxPhoneIntl(phone);
        if (!number) return triggerToast('Is customer ka mobile number nahi hai.', 'error');
        window.open(`https://wa.me/${number}?text=${encodeURIComponent(text)}`, '_blank');
      };
      const zxEscape = (value) => String(value ?? '').replace(/[&<>"]/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[ch]));
      const zxPrintHtml = (title, body) => {
        const frame = document.createElement('iframe');
        frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
        document.body.appendChild(frame);
        const doc = frame.contentWindow.document;
        doc.open();
        doc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${zxEscape(title)}</title><style>
          body{font-family:Segoe UI,Arial,sans-serif;color:#0f2133;margin:18px;font-size:12px}
          h1{font-size:18px;margin:0}h2{font-size:14px;margin:14px 0 6px}.muted{color:#64748b}
          table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border-bottom:1px solid #e2e8f0;padding:6px 8px;text-align:left}
          th{background:#f1f5f9;font-size:10px;text-transform:uppercase;letter-spacing:.05em}td.r,th.r{text-align:right}
          .head{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #0b84c6;padding-bottom:8px}
          .bill{page-break-inside:avoid;border:1px solid #cbd5e1;border-radius:8px;padding:10px 12px;margin:8px 0}
          .tot{font-weight:800}
        </style></head><body>${body}</body></html>`);
        doc.close();
        setTimeout(() => { try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (error) { triggerToast('Print nahi ho saka.', 'error'); } setTimeout(() => frame.remove(), 2000); }, 300);
      };
      const zxOpenKhata = (customer) => {
        if (!customer) return;
        if (!canOpenTab('customers')) return triggerToast('Customers ki permission nahi hai.', 'error');
        setGuaranteeDraft(String(Number(customer.securityDeposit) || 0));
        setKhataCustomerId(customer.id);
      };
      const zxSaveGuarantee = (customer) => {
        if (!hasPermission('edit-records')) return triggerToast('Edit Records permission chahiye.', 'error');
        const value = Math.max(0, Number(guaranteeDraft) || 0);
        const stamp = new Date().toISOString();
        setCustomers(prev => prev.map(c => c.id === customer.id ? { ...c, securityDeposit:value, updatedAt:stamp, syncStatus:'pending' } : c));
        recordActivity('Guarantee updated', 'Customers', `${customer.name}: ${zxRs(value)}`);
        triggerToast(`${customer.name} ki guarantee ${zxRs(value)} save ho gayi.`, 'success');
      };

      const hasMasterAccount = staff.some(member => member?.master === true && member.deleted !== true);
      const handleMasterSetup = (e) => {
        e.preventDefault();
        const user = String(setupForm.user || '').trim();
        const plant = String(setupForm.plant || '').trim();
        if (!plant) return setLoginError('Plant / company ka naam likhein.');
        if (user.length < 3) return setLoginError('Master username kam az kam 3 huroof ka ho.');
        if (String(setupForm.pass || '').length < 4) return setLoginError('Password kam az kam 4 huroof ka ho.');
        if (setupForm.pass !== setupForm.pass2) return setLoginError('Dono password match nahi kar rahe.');
        if (staff.some(member => member.deleted !== true && String(member.user || '').toLowerCase() === user.toLowerCase() && !(member.user === 'admin' && member.pass === 'admin') && !(member.user === 'staff' && member.pass === 'staff'))) return setLoginError('Yeh username pehle se mojood hai, doosra rakhein.');
        const stamp = new Date().toISOString();
        const master = { id:'MASTER', user, pass:setupForm.pass, role:'Admin', master:true, enabled:true, permissions:['*'], createdAt:stamp, updatedAt:stamp, deviceId:getCloudDeviceId(), syncStatus:'local', deleted:false };
        setStaff(prev => [master, ...prev.filter(member => member.id !== 'MASTER').map(member => {
          const isDemo = (member.user === 'admin' && member.pass === 'admin') || (member.user === 'staff' && member.pass === 'staff');
          return isDemo ? { ...member, enabled:false, deleted:true, deletedAt:stamp, updatedAt:stamp } : member;
        })]);
        setCompanySettings(prev => ({ ...prev, companyName:plant }));
        setPrintSettings(prev => ({ ...prev, headerLine1:plant, headerText:plant }));
        resetCounterSaleDraft();
        setActiveTab('dashboard');
        setCurrentUser({ id:'MASTER', user, role:'Admin', master:true, permissions:['*'] });
        setLoginError('');
        setSetupForm({ plant:'', user:'', pass:'', pass2:'' });
        triggerToast('Master Admin ban gaya. Khush aamdeed!', 'success');
      };

      if (!currentUser) {
        const brandLogo = companySettings?.logo || 'vendor/neer-pos-logo.png';
        const inputCls = 'w-full px-4 py-3 border border-slate-200 rounded-xl text-sm bg-slate-50 focus:bg-white focus:border-sky-500 focus:ring-4 focus:ring-sky-100 outline-none transition';
        return (
          <div className="min-h-screen zahi-login-bg flex items-center justify-center p-3 md:p-4">
            <div className="bg-white rounded-3xl shadow-2xl max-w-4xl w-full overflow-hidden grid grid-cols-1 md:grid-cols-2 border border-white/40">
              <div className="zahi-login-side text-white p-6 md:p-10 flex flex-col justify-between relative overflow-hidden">
                <div className="relative z-10">
                  <div className="w-16 h-16 md:w-24 md:h-24 rounded-2xl bg-white flex items-center justify-center shadow-lg p-2"><img src={brandLogo} alt="Logo" className="max-w-full max-h-full object-contain" /></div>
                  <h1 className="text-2xl md:text-3xl font-black mt-4 md:mt-6 leading-tight">{companySettings?.companyName || 'Neer Drinking Water'}</h1>
                  <p className="text-sky-100 text-sm mt-2 font-semibold">Customers, route sheet, khali bottles, guarantee aur hisaab — sab ek jagah.</p>
                  <div className="hidden md:block mt-8 space-y-3 text-sm font-semibold">
                    {[['fa-route','Daily Route Sheet'],['fa-recycle','Empty Jars & Guarantee'],['fa-store','Wholesale'],['fa-shield-halved','100% Offline · Auto Daily Backup']].map(([icon,label]) => <div key={label} className="flex items-center gap-3"><span className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center"><i className={`fa-solid ${icon}`}></i></span>{label}</div>)}
                  </div>
                </div>
                <div className="relative z-10 mt-4 md:mt-10 text-[11px] text-sky-100/90 font-semibold"><i className="fa-solid fa-droplet mr-1"></i>Zahi Water Management · {APP_VERSION}</div>
                <i className="fa-solid fa-droplet absolute -right-10 -bottom-16 text-[260px] text-white/10"></i>
              </div>
              <div className="p-6 md:p-10">
                {loginMode === 'local' ? (
                  <>
                    <h2 className="text-2xl font-black text-slate-800">Offline Login</h2>
                    <p className="text-sm text-slate-500 mt-1">Purane username wale account (bina email) se login.</p>
                    {loginError && <div className="bg-red-50 text-red-600 text-xs p-3 rounded-lg border border-red-200 mt-4 font-semibold">{loginError}</div>}
                    <form className="space-y-4 mt-6" onSubmit={handleManualLogin}>
                      <input type="text" value={loginUser} onChange={e=>setLoginUser(e.target.value)} placeholder="Username" className={inputCls} required autoFocus />
                      <input type="password" value={loginPass} onChange={e=>setLoginPass(e.target.value)} placeholder="Password" className={inputCls} required />
                      <button type="submit" className="w-full bg-slate-800 text-white font-black py-3 rounded-xl">Login</button>
                    </form>
                    <button type="button" onClick={()=>{setLoginMode('email');setLoginError('');}} className="mt-4 text-xs font-bold text-sky-700">← Email login pe wapas</button>
                  </>
                ) : (
                  <>
                    {loginMode === 'create' ? <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-50 text-amber-700 text-[11px] font-black border border-amber-200"><i className="fa-solid fa-crown"></i>Naya plant · Master Admin</div> : <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-50 text-sky-700 text-[11px] font-black border border-sky-200"><i className="fa-solid fa-cloud"></i>Cloud Login · PC + Mobile sync</div>}
                    <h2 className="text-2xl font-black text-slate-800 mt-3">{loginMode === 'create' ? 'Master Admin account banayein' : 'Khush aamdeed 👋'}</h2>
                    <p className="text-sm text-slate-500 mt-1">{loginMode === 'create' ? 'Pehli dafa: aap ka email is plant ka Master Admin banega. Doosre users aap khud Staff & Permissions se banayenge.' : 'Apne email aur password se login karein.'}</p>
                    {loginError && <div className="bg-red-50 text-red-600 text-xs p-3 rounded-lg border border-red-200 mt-4 font-semibold">{loginError}</div>}
                    {loginMode !== 'create' && loginError && loginError.includes('Naya account') && <button type="button" onClick={()=>{setLoginMode('create');setLoginError('');}} className="w-full mt-3 bg-amber-50 border border-amber-300 text-amber-800 font-black py-2.5 rounded-xl text-sm"><i className="fa-solid fa-user-plus mr-2"></i>Naya account banayein</button>}
                    <form className="space-y-3 mt-5" onSubmit={e => handleEmailLogin(e, loginMode === 'create' ? 'create' : 'login')}>
                      {loginMode === 'create' && <input value={setupForm.plant} onChange={e=>setSetupForm(f=>({...f,plant:e.target.value}))} placeholder="Plant ka naam (e.g. Neer Drinking Water)" className={inputCls} />}
                      <div className="relative"><i className="fa-solid fa-envelope absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"></i><input type="email" inputMode="email" autoComplete="username" value={loginUser} onChange={e=>setLoginUser(e.target.value)} placeholder="Email" className={`${inputCls} pl-11`} required autoFocus /></div>
                      <div className="relative"><i className="fa-solid fa-lock absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"></i><input type="password" autoComplete={loginMode === 'create' ? 'new-password' : 'current-password'} value={loginPass} onChange={e=>setLoginPass(e.target.value)} placeholder="Password (kam az kam 6)" className={`${inputCls} pl-11`} required /></div>
                      {loginMode === 'create' && <input type="password" autoComplete="new-password" value={loginPass2} onChange={e=>setLoginPass2(e.target.value)} placeholder="Dobara password" className={inputCls} required />}
                      <button type="submit" disabled={Boolean(loginBusy)} className="w-full bg-sky-600 hover:bg-sky-700 disabled:opacity-70 text-white font-black py-3 rounded-xl shadow-lg shadow-sky-200 transition">{loginBusy ? <><i className="fa-solid fa-spinner fa-spin mr-2"></i>{loginBusy}</> : loginMode === 'create' ? <><i className="fa-solid fa-crown mr-2"></i>Master Admin Banayein</> : <><i className="fa-solid fa-right-to-bracket mr-2"></i>Login</>}</button>
                    </form>
                    <div className="flex flex-wrap justify-between gap-2 mt-4 text-xs font-bold">
                      {loginMode === 'create' ? <button type="button" onClick={()=>{setLoginMode('email');setLoginError('');}} className="text-sky-700">← Login pe wapas</button> : <button type="button" onClick={()=>{setLoginMode('create');setLoginError('');}} className="text-amber-700"><i className="fa-solid fa-crown mr-1"></i>Pehli dafa? Naya Master account</button>}
                      {loginMode !== 'create' && <button type="button" onClick={()=>handlePasswordResetEmail()} className="text-slate-500">Password bhool gaye?</button>}
                    </div>
                    {hasMasterAccount && <button type="button" onClick={()=>{setLoginMode('local');setLoginError('');}} className="mt-3 text-[11px] font-bold text-slate-400">Offline / username login</button>}
                    {currentDeviceBlockReason&&<button type="button" onClick={registerThisDevice} className="w-full mt-3 bg-amber-500 text-white font-bold py-3 rounded-lg"><i className="fa-solid fa-computer mr-2"></i>Register This Device Again</button>}
                    {deviceRegistrationOpen&&<div className="mt-4 border border-sky-200 bg-sky-50 rounded-xl p-3 space-y-2"><input value={deviceRegistrationName} onChange={e=>setDeviceRegistrationName(e.target.value)} placeholder="Device Name" className="w-full border rounded-lg px-3 py-2 text-sm bg-white"/><select value={deviceRegistrationType} onChange={e=>setDeviceRegistrationType(e.target.value)} className="w-full border rounded-lg px-3 py-2 text-sm bg-white">{DEVICE_TYPES.map(type=><option key={type}>{type}</option>)}</select><select value={deviceRegistrationRole} onChange={e=>setDeviceRegistrationRole(e.target.value)} className="w-full border rounded-lg px-3 py-2 text-sm bg-white">{DEVICE_ROLES.map(role=><option key={role}>{role}</option>)}</select><button type="button" onClick={saveThisDeviceRegistration} className="w-full bg-emerald-600 text-white font-bold py-2.5 rounded-lg">Save / Register Device</button></div>}
                  </>
                )}
              </div>
            </div>
          </div>
        );
      }

      return (
        <div className="mu-app-shell zx-shell bg-slate-50 text-slate-800 min-h-screen flex flex-col font-sans relative">
          
          {/* SCREEN SIMULATOR MODAL */}
          {activeReceiptPreview && (
            <div className="fixed inset-0 bg-black/60 z-[180] flex items-center justify-center p-4 overflow-y-auto animate-fadeIn">
              <div className="bg-white rounded-2xl max-w-sm w-full shadow-2xl border border-slate-200 overflow-hidden my-8">
                {/* Modal Header */}
                <div className="bg-slate-900 text-white px-5 py-4 flex justify-between items-center">
                  <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
                    <i className="fa-solid fa-receipt text-sky-400"></i> Receipt Simulator
                  </span>
                  <button 
                    onClick={() => setActiveReceiptPreview(null)} 
                    className="text-slate-400 hover:text-white transition"
                  >
                    <i className="fa-solid fa-xmark text-lg"></i>
                  </button>
                </div>

                {/* Simulated Thermal Roll Content */}
                <div className="p-6 bg-amber-50/30 overflow-y-auto max-h-[450px]">
                  <div className="bg-white border border-slate-200 shadow-sm p-4 rounded-xl font-mono text-[11px] text-slate-800 leading-relaxed max-w-[280px] mx-auto">
                    <div className="text-center border-b border-dashed border-slate-300 pb-3 mb-3">
                      {printSettings?.showLogo !== false && <img src={companySettings?.logo || 'vendor/neer-pos-logo.png'} alt="Company Logo" className="w-28 h-auto mx-auto mb-1 grayscale contrast-200" />}
                      {printSettings?.showHeaderLine1!==false&&<h4 className="font-black m-0" style={{fontSize:`${Number(printSettings?.headerLine1FontSize||14)}px`}}>{printSettings?.headerLine1 || printSettings?.headerText || companySettings?.companyName || companySettings?.softwareName || 'Zahi Water Management'}</h4>}
                      {printSettings?.showHeaderLine2!==false&&<p className="m-0 font-bold text-slate-700" style={{fontSize:`${Number(printSettings?.headerLine2FontSize||10)}px`}}>{printSettings?.headerLine2 || `Contact: ${companySettings?.phone || ''}`}</p>}
                      <p className="m-0 mt-1 pt-1 border-t border-dashed border-slate-400 text-[11px] font-black">{String(activeReceiptPreview.receiptTitle || '').includes('DEPOSIT') ? 'CASH DEPOSIT SLIP' : 'INVOICE'} #{activeReceiptPreview.invoiceId}</p>
                      {activeReceiptPreview.copyLabel&&<p className="m-0 text-[10px] font-black border border-slate-800 mt-1">{activeReceiptPreview.copyLabel}</p>}
                      <p className="m-0 text-[10px] font-black">{formatReceiptDate(activeReceiptPreview.date)} {activeReceiptPreview.saleTime}</p>
                    </div>

                    <table className="w-full text-[10px] mb-3">
                      <tbody>
                        <tr><td className="text-slate-500">Grahak:</td><td className="text-right font-bold">{activeReceiptPreview.customerName}</td></tr>
                        {activeReceiptPreview.customerPhone !== 'N/A' && (
                          <tr><td className="text-slate-500 font-semibold">Phone:</td><td className="text-right font-semibold">{activeReceiptPreview.customerPhone}</td></tr>
                        )}
                        <tr><td className="text-slate-500">Served By:</td><td className="text-right capitalize">{activeReceiptPreview.staff}</td></tr>
                        {activeReceiptPreview.rider && (
                          <tr><td className="text-slate-500">Delivery Rider:</td><td className="text-right font-bold capitalize">{activeReceiptPreview.rider}</td></tr>
                        )}
                      </tbody>
                    </table>

                    <div className="border-b border-dashed border-slate-300 my-2"></div>

                    <table className="w-full text-[11px] mb-3 border-collapse">
                      <thead>
                        <tr className="border-2 border-slate-800 font-black text-slate-900">
                          <th className="text-left py-1 px-1">Product</th>
                          <th className="text-center py-1">Qty.</th>
                          <th className="text-right py-1">Price</th>
                          <th className="text-right py-1 px-1">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeReceiptPreview.items && activeReceiptPreview.items.length > 0 ? (
                          activeReceiptPreview.items.map((item, idx) => (
                            <tr key={idx} className="border-b border-slate-100">
                            <td className="py-1 pr-1 break-words max-w-[110px]">{item.name}</td>
                              <td className="py-1 text-center font-bold">{item.qty}</td>
                              <td className="py-1 text-right">{item.rate}</td>
                              <td className="py-1 text-right font-bold">Rs {item.amount}</td>
                            </tr>
                          ))
                        ) : (
                          <tr className="border-b border-slate-100">
                            <td className="py-1">Water Supply Item</td>
                            <td className="py-1 text-center font-bold">1</td>
                            <td className="py-1 text-right">{activeReceiptPreview.total}</td>
                            <td className="py-1 text-right font-bold">Rs {activeReceiptPreview.total}</td>
                          </tr>
                        )}
                      </tbody>
                    </table>

                    <div className="border-b border-dashed border-slate-300 my-2"></div>

                    <table className="w-full text-[12px] font-bold">
                      <tbody>
                        <tr>
                          <td className="text-slate-700">Total:</td>
                          <td className="text-right">Rs {activeReceiptPreview.subtotal}</td>
                        </tr>
                        {activeReceiptPreview.paymentMethod === 'Received' && activeReceiptPreview.hasCashTender && <>
                          <tr><td className="text-slate-700">Cash Received:</td><td className="text-right font-black">Rs {activeReceiptPreview.cashReceived}</td></tr>
                          <tr><td className="text-slate-700">Cash Refund / Change:</td><td className="text-right font-black">Rs {activeReceiptPreview.changeDue}</td></tr>
                        </>}
                        {activeReceiptPreview.discount > 0 && (
                          <tr>
                            <td className="text-red-500">Discount:</td>
                            <td className="text-right text-red-600">-Rs {activeReceiptPreview.discount}</td>
                          </tr>
                        )}
                        <tr className="text-base font-black border-y-2 border-slate-800">
                          <td className="py-1">Grand Total / Payable:</td>
                          <td className="text-right pt-1 text-sky-700">Rs {activeReceiptPreview.total}</td>
                        </tr>
                        <tr>
                          <td className="text-slate-500 font-normal">Payment:</td>
                          <td className={`text-right font-bold uppercase text-[9px] ${activeReceiptPreview.paymentMethod === 'Online' ? 'text-sky-600' : activeReceiptPreview.paymentMethod === 'Received' ? 'text-emerald-600' : 'text-rose-600'}`}>
                            {activeReceiptPreview.paymentMethod || 'Cash'} / {activeReceiptPreview.paymentStatus || 'PAID'}
                          </td>
                        </tr>
                      </tbody>
                    </table>

                    {printSettings?.showQr && printSettings?.paymentQr && (
                      <div className="text-center border-y border-dashed border-slate-300 py-2 my-2">
                        <img src={printSettings.paymentQr} alt="Payment QR" className="w-24 h-24 object-contain mx-auto grayscale contrast-200" />
                        <p className="m-0 mt-1 text-[9px] font-black text-slate-600">Scan to Pay</p>
                      </div>
                    )}

                    <div className="border-b border-dashed border-slate-300 my-2"></div>
                    <div className="text-center font-bold text-slate-700 mt-2">
                      {printSettings?.showFooterLine1!==false&&<p className="m-0" style={{fontSize:`${Number(printSettings?.footerLine1FontSize||8)}pt`,whiteSpace:'pre-line'}}>{printSettings?.footerLine1 || DEFAULT_PRINT_SETTINGS.footerLine1}</p>}
                      {printSettings?.showFooterLine2!==false&&<p className="m-0 mt-1" style={{fontSize:`${Number(printSettings?.footerLine2FontSize||9)}px`}}>{printSettings?.footerLine2 || 'T&C: Kindly verify all items and quantities before checkout.'}</p>}
                      {printSettings?.showFooterLine3!==false&&<p className="m-0 mt-1" style={{fontSize:`${Number(printSettings?.footerLine3FontSize||9)}px`}}>{printSettings?.footerLine3 || printSettings?.footerText || companySettings?.receiptFooter || 'Thank you for choosing NEER.'}</p>}
                      <p className="m-0 mt-1 text-[8px]">Zahi Water Management {APP_VERSION}</p>
                    </div>
                  </div>
                </div>

                {/* Print Trigger Button */}
                <div className="bg-slate-50 border-t border-slate-200 px-5 py-4 flex gap-2">
                  <button 
                    onClick={() => setActiveReceiptPreview(null)} 
                    className="flex-1 py-2 px-4 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-extrabold rounded-lg transition"
                  >
                    Close Preview
                  </button>
                  <button 
                    onClick={() => {
                      triggerThermalPrint('invoice', activeReceiptPreview);
                      setActiveReceiptPreview(null);
                    }} 
                    className="flex-1 py-2 px-4 bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold rounded-lg shadow-md transition flex items-center justify-center gap-1.5"
                  >
                    <i className="fa-solid fa-print"></i> Send to POS-80
                  </button>
                </div>
              </div>
            </div>
          )}

          {printData && (
            <div id="thermal-print-area" className="hidden" style={{'--receipt-font-size':`${Math.max(6,Math.min(24,Number(printSettings?.fontSize||12)))}px`,'--receipt-line-spacing':Math.max(0.8,Math.min(2.5,Number(printSettings?.lineSpacing||1.25))),'--receipt-paper-width':printSettings?.paperSize==='58mm'?'54mm':'76mm'}}>
              {printData.type === 'invoice' && (
                <div>
                  <div className="text-center">
                    {printSettings?.showLogo !== false && <img src={companySettings?.logo || 'vendor/neer-pos-logo.png'} alt="Company Logo" className="receipt-logo" />}
                    {printSettings?.showHeaderLine1!==false&&<h3 className="m-0" style={{fontSize:`${Number(printSettings?.headerLine1FontSize||14)}px`}}>{printSettings?.headerLine1 || printSettings?.headerText || companySettings?.companyName || companySettings?.softwareName || 'Zahi Water Management'}</h3>}
                    {printSettings?.showHeaderLine2!==false&&<p className="m-0" style={{fontSize:`${Number(printSettings?.headerLine2FontSize||10)}px`}}>{printSettings?.headerLine2 || `Contact: ${companySettings?.phone || ''}`}</p>}
                    <div className="dashed-line"></div>
                    <table className="w-full text-[10px] font-black">
                      <tbody>
                        <tr>
                          <td className="text-left">{String(printData.payload.receiptTitle || '').includes('DEPOSIT') ? 'DEPOSIT SLIP' : 'INVOICE'}</td>
                          <td className="text-right">{printData.payload.invoiceId || ''}</td>
                        </tr>
                      </tbody>
                    </table>
                    {printData.payload.copyLabel&&<p className="m-0 text-[10px] font-black border-y border-black">{printData.payload.copyLabel}</p>}
                  </div>

                  <table className="w-full text-[8px] mb-1">
                    <tbody>
                      <tr className="receipt-date-row"><td>Date / Time:</td><td className="text-right">{formatReceiptDate(printData.payload.date)} {printData.payload.saleTime}</td></tr>
                      <tr><td>Cashier:</td><td className="text-right capitalize">{printData.payload.staff}</td></tr>
                    </tbody>
                  </table>

                  <div className="dashed-line"></div>

                  <table className="w-full text-[10px] mb-1">
                    <tbody>
                      <tr><td>Customer Name:</td><td className="text-right font-black">{printData.payload.customerName}</td></tr>
                      <tr><td>Phone:</td><td className="text-right">{printData.payload.customerPhone || 'N/A'}</td></tr>
                    </tbody>
                  </table>

                  <div className="dashed-line"></div>

                  {String(printData.payload.receiptTitle || '').includes('DEPOSIT') ? (
                    <>
                      <table className="receipt-items w-full mb-1">
                        <thead><tr><th className="text-left">Description</th><th className="text-right">Amount</th></tr></thead>
                        <tbody><tr><td>Cash Deposit / Recovery</td><td className="text-right">Rs {Number(printData.payload.depositAmount || printData.payload.paidAmount || 0).toLocaleString()}</td></tr></tbody>
                      </table>
                      <div className="dashed-line"></div>
                      <table className="receipt-totals w-full font-bold">
                        <tbody>
                          <tr><td>Previous Balance:</td><td className="text-right">{formatLedgerBalance(printData.payload.previousBalance || 0)}</td></tr>
                          <tr><td>Cash Deposit:</td><td className="text-right">Rs {Number(printData.payload.depositAmount || printData.payload.paidAmount || 0).toLocaleString()}</td></tr>
                          <tr><td colSpan="2" className="receipt-divider-strong">==============================</td></tr>
                          <tr className="receipt-grand-total"><td>Remaining / Advance:</td><td className="text-right">{formatLedgerBalance(printData.payload.newBalance || 0)}</td></tr>
                          <tr><td colSpan="2" className="receipt-divider-strong">==============================</td></tr>
                        </tbody>
                      </table>
                    </>
                  ) : (
                    <>
                      <table className="receipt-items w-full mb-1">
                        <thead>
                          <tr>
                            <th className="text-left">Item</th>
                            <th className="text-center">Qty</th>
                            <th className="text-right">Rate</th>
                            <th className="text-right">Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(printData.payload.items || []).map((item, idx) => (
                            <tr key={idx}>
                              <td className="break-words max-w-[31mm]">{item.name}</td>
                              <td className="text-center">{item.qty}</td>
                              <td className="text-right">{Number(item.rate || 0).toLocaleString()}</td>
                              <td className="text-right">{Number(item.amount || 0).toLocaleString()}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      <div className="dashed-line"></div>

                      <table className="receipt-totals w-full font-bold">
                        <tbody>
                          <tr><td>Subtotal:</td><td className="text-right">Rs {Number(printData.payload.subtotal || 0).toLocaleString()}</td></tr>
                          <tr><td>Discount:</td><td className="text-right">Rs {Number(printData.payload.discount || 0).toLocaleString()}</td></tr>
                          <tr><td>Previous Balance:</td><td className="text-right">{formatLedgerBalance(printData.payload.previousBalance || 0)}</td></tr>
                          <tr><td>Current Bill:</td><td className="text-right">Rs {Number(printData.payload.currentBill || printData.payload.total || 0).toLocaleString()}</td></tr>
                          <tr><td colSpan="2" className="receipt-divider-strong">==============================</td></tr>
                          <tr className="receipt-grand-total"><td>Total Payable:</td><td className="text-right">Rs {Number((printData.payload.previousBalance || 0) + (printData.payload.currentBill || printData.payload.total || 0)).toLocaleString()}</td></tr>
                          <tr><td>Paid Amount:</td><td className="text-right">Rs {Number(printData.payload.paidAmount || 0).toLocaleString()}</td></tr>
                          <tr><td>New Current Balance:</td><td className="text-right font-black">{formatLedgerBalance(printData.payload.newBalance || 0)}</td></tr>
                          <tr><td colSpan="2" className="receipt-divider-strong">==============================</td></tr>
                        </tbody>
                      </table>
                    </>
                  )}

                  <table className="w-full text-[10px] mb-1">
                    <tbody>
                      <tr><td>Payment:</td><td className="text-right font-black">{printData.payload.paymentMethod || 'Cash'} / {printData.payload.paymentStatus || 'PAID'}</td></tr>
                    </tbody>
                  </table>

                  {printSettings?.showQr && printSettings?.paymentQr && (
                    <>
                      <div className="dashed-line"></div>
                      <div className="text-center">
                        <img src={printSettings.paymentQr} alt="Payment QR" style={{width:'25mm',height:'25mm',objectFit:'contain',filter:'grayscale(1) contrast(2)'}} />
                        <p className="m-0 text-[8px] font-black">Scan to Pay</p>
                      </div>
                    </>
                  )}

                  <div className="dashed-line"></div>
                  <div className="text-center font-bold mt-2">
                    {printSettings?.showFooterLine1!==false&&<p className="m-0" style={{fontSize:`${Number(printSettings?.footerLine1FontSize||8)}pt`,whiteSpace:'pre-line'}}>{printSettings?.footerLine1 || DEFAULT_PRINT_SETTINGS.footerLine1}</p>}
                    {printSettings?.showFooterLine2!==false&&<p className="m-0 mt-1" style={{fontSize:`${Number(printSettings?.footerLine2FontSize||9)}px`}}>{printSettings?.footerLine2 || 'T&C: Kindly verify all items and quantities before checkout.'}</p>}
                    {printSettings?.showFooterLine3!==false&&<p className="m-0 mt-1" style={{fontSize:`${Number(printSettings?.footerLine3FontSize||9)}px`}}>{printSettings?.footerLine3 || printSettings?.footerText || companySettings?.receiptFooter || 'Thank you for choosing NEER.'}</p>}
                    <p className="m-0 mt-1 text-[8px]">Zahi Water Management {APP_VERSION}</p>
                  </div>
                </div>
              )}

              {printData.type === 'ledger' && (
                <div>
                  <div className="text-center">
                    {printSettings?.showLogo !== false && <img src={companySettings?.logo || 'vendor/neer-pos-logo.png'} alt="Company Logo" className="receipt-logo" />}
                    <h3 className="text-sm font-extrabold m-0">{companySettings?.companyName || 'Zahi Water Management'}</h3>
                    <p className="m-0 text-[9px]">Ledger Account Statement (POS-80)</p>
                    <div className="dashed-line"></div>
                  </div>

                  <table className="w-full text-[9px] mb-2">
                    <tbody>
                      <tr><td>Customer:</td><td className="text-right font-bold">{printData.payload.customerName}</td></tr>
                      <tr><td>Phone:</td><td className="text-right">{printData.payload.customerPhone}</td></tr>
                      <tr><td>Route:</td><td className="text-right">{printData.payload.customerRoute}</td></tr>
                      <tr><td>Printed On:</td><td className="text-right">{printData.payload.printedAt}</td></tr>
                    </tbody>
                  </table>

                  <div className="dashed-line"></div>

                  <div className="bg-slate-50 p-2 text-center text-[10px] font-bold mb-2">
                    <p className="m-0 text-red-700">Total Balance: {formatLedgerBalance(printData.payload.currentBalance || 0)}</p>
                    <p className="m-0 text-amber-700">Outstanding Bottles: {printData.payload.emptyJars} Jars</p>
                  </div>

                  <div className="dashed-line"></div>

                  <table className="w-full text-[8px]">
                    <thead>
                      <tr className="font-bold border-b">
                        <th className="text-left">Date</th>
                        <th className="text-left">Particulars</th>
                        <th className="text-right">Dr(+)</th>
                        <th className="text-right">Cr(-)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {printData.payload.logs.map((log, i) => (
                        <tr key={i} className="border-b">
                          <td>{log.date}</td>
                          <td className="max-w-[20mm] truncate">{log.type}</td>
                          <td className="text-right text-red-600">{log.debit > 0 ? log.debit : '-'}</td>
                          <td className="text-right text-green-600">{log.credit > 0 ? log.credit : '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div className="dashed-line"></div>
                  <div className="text-center text-[8px] mt-2">
                    <p className="m-0">End of Ledger Account Statement</p>
                    <p className="m-0">{companySettings?.poweredBy || 'Powered by Zahi Apps'}</p>
                  </div>
                </div>
              )}
            </div>
          )}

          {modal.visible && (
            <div className="fixed inset-0 bg-black/60 z-[200] flex items-center justify-center p-4 animate-fadeIn">
              <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-100 transform scale-100 transition-all">
                <div className="text-center">
                  <div className={`inline-flex items-center justify-center w-12 h-12 rounded-full mb-4 ${
                    modal.type === 'danger' ? 'bg-red-100 text-red-600' : 
                    modal.type === 'success' ? 'bg-emerald-100 text-emerald-600' : 'bg-sky-100 text-sky-600'
                  }`}>
                    {modal.type === 'danger' ? <i className="fa-solid fa-triangle-exclamation text-xl"></i> : <i className="fa-solid fa-circle-info text-xl"></i>}
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 mb-2">{modal.title}</h3>
                  <p className="text-sm text-slate-500 mb-6">{modal.message}</p>
                  <div className="flex gap-3 justify-center">
                    {modal.showCancel && (
                      <button onClick={modal.onCancel} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg transition">
                        Cancel
                      </button>
                    )}
                    <button onClick={modal.onConfirm} className={`px-5 py-2 text-white text-xs font-bold rounded-lg shadow-md transition ${modal.type === 'danger' ? 'bg-red-600 hover:bg-red-700' : 'bg-sky-600 hover:bg-sky-700'}`}>
                      Confirm Action
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {settleModalOpen && activeOrderToSettle && (
            <div className="fixed inset-0 bg-black/60 z-[150] flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-100 animate-fadeIn">
                <div className="text-center mb-4">
                  <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-amber-100 text-amber-600 text-2xl mb-2">
                    <i className="fa-solid fa-truck"></i>
                  </div>
                  <h3 className="text-lg font-bold text-slate-900">Settle & Deliver Order</h3>
                  <p className="text-xs text-slate-500">Update delivered quantity and empty bottle returns.</p>
                </div>
                
                <div className="space-y-3 text-left my-4">
                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-100 text-xs font-semibold">
                    <p><strong>Customer:</strong> {activeOrderToSettle.customerName}</p>
                    <p className="mt-1"><strong>Delivered Size:</strong> {products.find(p => p.id === activeOrderToSettle.product)?.name} ({activeOrderToSettle.qty} Units)</p>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1"><i className="fa-solid fa-motorcycle text-sky-600 mr-1"></i>Delivery Rider *</label>
                    <select value={settlementRiderId} onChange={e => setSettlementRiderId(e.target.value)} className="w-full px-3 py-2 border border-sky-200 rounded-lg text-sm focus:outline-none bg-white font-bold" required>
                      <option value="">-- Select Rider --</option>
                      {activeRiders.map(rider => <option key={rider.id} value={rider.id}>{rider.name}{rider.vehicle ? `  -  ${rider.vehicle}` : ''}</option>)}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Status Action</label>
                    <select 
                      value={settlePaymentType}
                      onChange={e => setSettlePaymentType(e.target.value)}
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-sm focus:outline-none bg-white font-semibold"
                    >
                      <option value="Received">Confirm Delivery: Rider Cash</option>
                      <option value="Online">Confirm Delivery: Rider Online / Bank</option>
                      <option value="Pending">Confirm Delivery: Add to Udhaar</option>
                      {currentUser.role === 'Admin' && <option value="Cancelled">Cancel Order</option>}
                    </select>
                  </div>

                  {activeOrderToSettle.product === 'prod-19l' && settlePaymentType !== 'Cancelled' && (
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Returned Empty Jars</label>
                      <input 
                        type="number" 
                        min="0"
                        value={returnedEmptiesCount}
                        onChange={e => setReturnedEmptiesCount(e.target.value)}
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-sm focus:outline-none font-bold"
                      />
                    </div>
                  )}
                </div>

                <div className="flex gap-3 justify-center mt-6">
                  <button onClick={() => setSettleModalOpen(false)} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg transition">
                    Cancel
                  </button>
                  <button onClick={saveOrderSettlement} className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-md transition">
                    Confirm Dispatch
                  </button>
                </div>
              </div>
            </div>
          )}

          {adminEditModal.visible && (
            <div className="fixed inset-0 bg-black/60 z-[260] flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 animate-fadeIn">
                <h3 className="text-lg font-black text-slate-900 mb-1">Edit Record</h3>
                <p className="text-xs text-slate-500 mb-4">{adminEditModal.record?.title} - {adminEditModal.record?.id}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Date</label><input type="date" value={adminEditModal.date} onChange={e=>setAdminEditModal(prev=>({...prev,date:e.target.value}))} className="w-full border rounded-lg px-3 py-2 font-bold"/></div>
                  <div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Amount</label><input type="number" min="0" value={adminEditModal.amount} onChange={e=>setAdminEditModal(prev=>({...prev,amount:e.target.value}))} className="w-full border rounded-lg px-3 py-2 font-bold"/></div>
                  <div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Status</label><select value={adminEditModal.status} onChange={e=>setAdminEditModal(prev=>({...prev,status:e.target.value}))} className="w-full border rounded-lg px-3 py-2 bg-white font-bold"><option>Delivered</option><option>Pending</option><option>Cancelled</option></select></div>
                  <div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Payment</label><select value={adminEditModal.payment} onChange={e=>setAdminEditModal(prev=>({...prev,payment:e.target.value}))} className="w-full border rounded-lg px-3 py-2 bg-white font-bold"><option>Cash</option><option>Online</option><option>Credit</option><option>Cancelled</option></select></div>
                </div>
                <div className="flex gap-2 justify-end mt-5">
                  <button onClick={()=>setAdminEditModal({ visible:false, record:null, date:'', amount:'', status:'Delivered', payment:'Cash' })} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold">Cancel</button>
                  <button onClick={applyAdminEditModal} className="px-5 py-2 rounded-lg bg-sky-600 text-white text-xs font-black">Save Changes</button>
                </div>
              </div>
            </div>
          )}

          {toast.visible && (
            <div className="fixed bottom-5 right-5 z-[200] bg-slate-900 text-white text-xs font-semibold px-4 py-3 rounded-xl shadow-lg flex items-center gap-2 transition duration-300 border border-slate-800 animate-fadeIn">
              <i className={`fa-solid fa-circle-check ${toast.type === 'success' ? 'text-emerald-400' : 'text-rose-400'}`}></i>
              <span>{toast.message}</span>
            </div>
          )}

          {khataCustomerId && (() => {
            const c = customers.find(item => item.id === khataCustomerId);
            if (!c) return null;
            const all = zxAllOrders();
            const ym = getLocalISODate().slice(0, 7);
            const month = zxCustomerMonth(c.id, ym, all);
            const productName = (id) => products.find(p => p.id === id)?.name || 'Pani';
            const timeline = [
              ...all.filter(o => o.customerId === c.id).map(o => ({ key:`o-${o.id}`, date:o.date, stamp:o.createdAt || o.updatedAt || o.date, icon:'fa-droplet', tone:'bg-sky-100 text-sky-700', title:`${(Number(o.qty) || 0) + (Number(o.freeQty) || 0)} × ${productName(o.product)}`, sub:`${o.id} · ${o.paymentMethod || o.collectionMode || ''}`, amount:Number(o.totalBill) || 0, status:o.status })),
              ...payments.filter(pm => pm.customerId === c.id && pm.deleted !== true).map(pm => ({ key:`p-${pm.id}`, date:pm.date, stamp:pm.createdAt || pm.date, icon:'fa-hand-holding-dollar', tone:'bg-emerald-100 text-emerald-700', title:'Payment wusool', sub:`${pm.paymentMethod || pm.collectionMode || ''} ${pm.riderName ? `· ${pm.riderName}` : ''}`, amount:-(Number(pm.amount) || 0), status:'' })),
              ...emptyJarMovements.filter(mv => mv.customerId === c.id).map(mv => ({ key:`j-${mv.id}`, date:mv.date || String(mv.createdAt || '').slice(0, 10), stamp:mv.createdAt || mv.date, icon:'fa-recycle', tone:'bg-cyan-100 text-cyan-700', title:`Khali bottles ${Number(mv.delta) >= 0 ? '+' : ''}${Number(mv.delta) || 0}`, sub:mv.type || '', amount:null, status:'' }))
            ].sort((a, b) => String(b.stamp || '').localeCompare(String(a.stamp || ''))).slice(0, 60);
            const printStatement = () => {
              const rowsHtml = timeline.map(t => `<tr><td>${zxEscape(t.date || '')}</td><td>${zxEscape(t.title)}<div class="muted">${zxEscape(t.sub)}</div></td><td class="r">${t.amount === null ? '' : zxRs(Math.abs(t.amount)) + (t.amount < 0 ? ' (wusool)' : '')}</td></tr>`).join('');
              zxPrintHtml(`Khata ${c.name}`, `<div class="head"><div><h1>${zxEscape(zxPlantName())}</h1><div class="muted">Customer Khata</div></div><div><b>${zxEscape(c.name)}</b><br><span class="muted">${zxEscape(c.phone || '')} · ${zxEscape(c.area || '')}</span></div></div>
                <table><tr><th>Kul baqi</th><th>Khali bottles</th><th>Guarantee</th><th>Is mahine bottles</th></tr><tr><td class="tot">${zxRs(Math.max(0, Number(c.creditBalance) || 0))}</td><td>${Number(c.emptyGallons) || 0}</td><td>${zxRs(c.securityDeposit)}</td><td>${month.bottles}</td></tr></table>
                <h2>Lain-dain</h2><table><tr><th>Tareekh</th><th>Tafseel</th><th class="r">Raqam</th></tr>${rowsHtml}</table>`);
            };
            return (
              <div className="fixed inset-0 z-[170] bg-slate-950/50 backdrop-blur-sm flex justify-end" onMouseDown={e => { if (e.target === e.currentTarget) setKhataCustomerId(''); }}>
                <div className="zx-khata bg-[#f2f6fa] w-full max-w-[560px] h-full overflow-y-auto shadow-2xl animate-fadeIn">
                  <div className="zx-hero-main" style={{ borderRadius:0, padding:'22px 24px' }}>
                    <div className="relative z-10 flex items-start gap-4">
                      <div className="w-14 h-14 rounded-2xl bg-white/20 border border-white/30 grid place-items-center text-xl font-black uppercase">{String(c.name || '?').slice(0, 2)}</div>
                      <div className="flex-1 min-w-0"><p className="text-xs text-white/80 font-bold">Customer Khata · {c.id}</p><h2 className="text-2xl font-black truncate">{c.name}</h2><p className="text-sm text-white/85 font-semibold truncate"><i className="fa-solid fa-location-dot mr-1"></i>{c.address || '-'} · {c.area || 'Route nahi'}</p></div>
                      <button type="button" onClick={() => setKhataCustomerId('')} className="w-10 h-10 rounded-xl bg-white/15 hover:bg-white/25"><i className="fa-solid fa-xmark"></i></button>
                    </div>
                    <div className="relative z-10 flex flex-wrap gap-2 mt-4">
                      {c.phone && <a href={`tel:${c.phone}`} className="zx-pill"><i className="fa-solid fa-phone"></i>{c.phone}</a>}
                      <button type="button" className="zx-pill hover:bg-white/25" onClick={() => zxSendWhatsApp(c.phone, zxBillMessage(c, ym, month))}><i className="fa-brands fa-whatsapp"></i>Hisaab WhatsApp</button>
                      <button type="button" className="zx-pill hover:bg-white/25" onClick={printStatement}><i className="fa-solid fa-print"></i>Print</button>
                    </div>
                  </div>
                  <div className="p-5 space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                      {[['Kul Udhaar Baqi', zxRs(Math.max(0, Number(c.creditBalance) || 0)), 'fa-file-invoice-dollar', 'amber'], ['Khali Bottles', String(Number(c.emptyGallons) || 0), 'fa-recycle', 'cyan'], ['Is mahine Bottles', `${month.bottles}`, 'fa-bottle-water', 'blue'], ['Is mahine Bill', zxRs(month.bill), 'fa-file-invoice', 'green']].map(k => <div key={k[0]} className={`zx-kpi zx-tone-${k[3]}`} style={{ padding:'12px 14px' }}><div className="zx-kpi-top"><span className="zx-kpi-label">{k[0]}</span><span className="zx-kpi-icon" style={{ width:30, height:30 }}><i className={`fa-solid ${k[2]}`}></i></span></div><div className="zx-kpi-value" style={{ fontSize:21, marginTop:6 }}>{k[1]}</div></div>)}
                    </div>
                    <div className="zx-card">
                      <div className="flex items-center justify-between gap-3"><div><h3 className="zx-card-title"><i className="fa-solid fa-shield-heart text-violet-500 mr-2"></i>Guarantee / Security</h3><p className="zx-card-sub">Bottles ki zamanat jo customer ne jama karwayi</p></div><strong className="text-lg text-violet-700">{zxRs(c.securityDeposit)}</strong></div>
                      {hasPermission('edit-records') && <div className="flex gap-2 mt-3"><input type="number" min="0" value={guaranteeDraft} onChange={e => setGuaranteeDraft(e.target.value)} className="flex-1 border rounded-lg px-3 py-2 text-sm" placeholder="Raqam" /><button type="button" onClick={() => zxSaveGuarantee(c)} className="bg-violet-600 text-white px-4 rounded-lg text-xs font-black">Save</button></div>}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {canOpenTab('dispatch') && <button type="button" onClick={() => { setOrderCustId(c.id); setManualPhone(c.phone || ''); setManualName(c.name || ''); setManualAddress(c.address || ''); setSalesDeskMode('dispatch'); setKhataCustomerId(''); openPermittedTab('dispatch'); }} className="zx-hero-action justify-center flex-col text-center"><i className="fa-solid fa-truck-fast"></i><span>Nayi Order</span></button>}
                      {canOpenTab('ledger') && <button type="button" onClick={() => { setKhataCustomerId(''); handleGlobalSearchOpen({ type:'Customer Ledger', title:c.name, tab:'ledger', id:c.id, mode:'customer-ledger' }); }} className="zx-hero-action justify-center flex-col text-center"><i className="fa-solid fa-hand-holding-dollar"></i><span>Payment Lo</span></button>}
                      {canOpenTab('gallon-ledger') && <button type="button" onClick={() => { setKhataCustomerId(''); handleGlobalSearchOpen({ type:'Empty Jar', title:c.name, tab:'gallon-ledger', id:c.id, mode:'empty-jar' }); }} className="zx-hero-action justify-center flex-col text-center"><i className="fa-solid fa-recycle"></i><span>Bottles</span></button>}
                    </div>
                    <div className="zx-card">
                      <div className="zx-card-head"><div><h3 className="zx-card-title">Lain-dain ki Tareekh</h3><p className="zx-card-sub">Orders, payments aur bottles — naye se purane</p></div></div>
                      <div className="zx-list">
                        {timeline.map(t => <div key={t.key} className="zx-row"><span className={`zx-row-avatar ${t.tone}`}><i className={`fa-solid ${t.icon}`}></i></span><div className="zx-row-main"><strong>{t.title}</strong><span>{t.date} · {t.sub}</span></div><div className="zx-row-end">{t.amount === null ? '' : <span className={t.amount < 0 ? 'text-emerald-600' : ''}>{t.amount < 0 ? '−' : ''}{zxRs(Math.abs(t.amount))}</span>}{t.status && <small><span className={`zx-status ${t.status === 'Delivered' ? 'zx-status-done' : t.status === 'Cancelled' ? 'zx-status-off' : 'zx-status-wait'}`}>{t.status}</span></small>}</div></div>)}
                        {!timeline.length && <div className="zx-empty"><i className="fa-solid fa-clock-rotate-left"></i>Abhi koi lain-dain nahi</div>}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          <aside className={`zx-sidebar ${sidebarCollapsed ? 'is-collapsed' : ''}`}>
            <div className="zx-brand">
              <div className="zx-brand-logo"><img src={companySettings?.logo || 'vendor/neer-pos-logo.png'} alt="Logo" /></div>
              <div className="zx-brand-text"><strong>{companySettings?.companyName || 'Neer Drinking Water'}</strong><span><i className="fa-solid fa-droplet mr-1"></i>Zahi Water Management</span></div>
              <button type="button" className="zx-collapse" title="Menu chhota / bara" onClick={() => { const next = !sidebarCollapsed; setSidebarCollapsed(next); zahiStorage.setItem('zahi_sidebar_collapsed', next ? '1' : '0'); }}><i className={`fa-solid ${sidebarCollapsed ? 'fa-angles-right' : 'fa-angles-left'}`}></i></button>
            </div>
            <button type="button" className="zx-search-btn" onClick={() => setQuickActionOpen(true)} title="Dhoondo / Quick Action (Ctrl+K)"><i className="fa-solid fa-magnifying-glass"></i><span>Dhoondo ya kaam chunein…</span><kbd>Ctrl K</kbd></button>
            <div className="zx-day-chip" title="Active business day"><span className="zx-dot"></span><span>Business day: <b>{checkinDate}</b></span></div>
            <nav className="zx-nav">
              {NAV_SECTIONS.map(section => {
                const sectionItems = PRIMARY_NAV_ITEMS.filter(item => item.section === section).filter(canOpenNavItem);
                if (!sectionItems.length) return null;
                return (
                  <div key={`zx-${section}`} className="zx-nav-group">
                    <p className="zx-nav-label">{section}</p>
                    {sectionItems.map(item => (
                      <button type="button" key={`zx-nav-${item.id}`} title={item.label} onClick={() => openNavItem(item)} className={`zx-nav-item ${isNavItemActive(item) ? 'is-active' : ''}`}>
                        <i className={`fa-solid ${item.icon}`}></i><span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                );
              })}
            </nav>
            <div className="zx-side-foot">
              {(() => { const last = getTimeValue(lastBackupAt); const fresh = last && (Date.now() - last) < 26 * 60 * 60 * 1000; return (
                <button type="button" className={`zx-backup-chip ${fresh ? '' : 'is-warn'}`} title="Backup" onClick={() => { if (canOpenSettingsSubTab('backup-control')) { setSettingsSubTab('backup-control'); openPermittedTab('staff'); } }}>
                  <i className={`fa-solid ${fresh ? 'fa-shield-halved' : 'fa-triangle-exclamation'}`}></i>
                  <span>{fresh ? `Backup: ${new Date(last).toLocaleString([], { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' })}` : 'Backup baqi hai'}</span>
                </button>
              ); })()}
              <div className="zx-user">
                <div className="zx-avatar">{String(currentUser?.user || 'ZW').slice(0, 2)}</div>
                <div className="zx-user-text"><strong>{currentUser?.user}</strong>{currentUser?.master ? <span className="is-master"><i className="fa-solid fa-crown mr-1"></i>Master Admin</span> : <span>{currentUser?.role}</span>}</div>
                <button type="button" className="zx-logout" title="Logout" onClick={handleLogout}><i className="fa-solid fa-right-from-bracket"></i></button>
              </div>
            </div>
          </aside>

          {(() => {
            void myScreensTick;
            const me = staff.find(member => member.id === currentUser?.id) || {};
            const allowed = PRIMARY_NAV_ITEMS.filter(canOpenNavItem);
            const assigned = Array.isArray(me.mobileScreens) && me.mobileScreens.length ? allowed.filter(item => me.mobileScreens.includes(item.id)) : allowed;
            const myKey = `zahi_my_screens_${currentUser?.id || 'x'}`;
            let personal = null;
            try { personal = JSON.parse(zahiStorage.getItem(myKey) || 'null'); } catch (error) { personal = null; }
            const mine = Array.isArray(personal) && personal.length ? assigned.filter(item => personal.includes(item.id)) : assigned;
            const tabs = mine.slice(0, 4);
            const activeItem = PRIMARY_NAV_ITEMS.find(isNavItemActive);
            const pending = getPendingSyncQueue().length;
            const syncTone = !isCloudOnline ? 'is-off' : cloudError ? 'is-warn' : pending ? 'is-warn' : 'is-ok';
            const syncText = !isCloudOnline ? 'Offline' : cloudError ? 'Sync rukawat' : pending ? `${pending} baqi` : 'Sync';
            const shortLabel = (item) => ({ 'daily-checkin':'Route', dispatch:'Sale', ledger:'Payment', 'gallon-ledger':'Bottles', 'monthly-bill':'Bill', 'staff-cash-handovers':'Cash' }[item.id] || item.label.split(' ')[0]);
            const togglePersonal = (id) => {
              const base = Array.isArray(personal) && personal.length ? personal.filter(x => assigned.some(item => item.id === x)) : assigned.map(item => item.id);
              const next = base.includes(id) ? base.filter(x => x !== id) : [...base, id];
              if (!next.length) return triggerToast('Kam az kam aik screen zaroori hai.', 'error');
              zahiStorage.setItem(myKey, JSON.stringify(PRIMARY_NAV_ITEMS.map(item => item.id).filter(x => next.includes(x))));
              setMyScreensTick(t => t + 1);
            };
            return (
              <>
                <header className="zx-mhead">
                  <div className="zx-mhead-logo"><img src={companySettings?.logo || 'vendor/neer-pos-logo.png'} alt="" /></div>
                  <div className="zx-mhead-title"><strong>{activeItem?.label || 'Dashboard'}</strong><span>{companySettings?.companyName || 'Neer Drinking Water'}</span></div>
                  <button type="button" className={`zx-sync ${syncTone}`} onClick={() => isCloudOnline ? connectFirebaseAndSync(true) : triggerToast('Offline mode — login email se karein to sync chalega.', 'info')} title={cloudStatus}><i className={`fa-solid ${cloudBusy ? 'fa-rotate fa-spin' : syncTone === 'is-ok' ? 'fa-cloud' : syncTone === 'is-off' ? 'fa-cloud-slash' : 'fa-cloud-arrow-up'}`}></i>{syncText}</button>
                  <button type="button" className="zx-mhead-avatar" onClick={() => setMobileMoreOpen(true)} aria-label="Menu">{String(currentUser?.user || 'ZW').slice(0, 2)}</button>
                </header>
                <nav className="zx-mtabs">
                  {tabs.map(item => <button type="button" key={`mt-${item.id}`} onClick={() => openNavItem(item)} className={isNavItemActive(item) ? 'is-active' : ''}><i className={`fa-solid ${item.icon}`}></i><span>{shortLabel(item)}</span></button>)}
                  <button type="button" onClick={() => setMobileMoreOpen(true)} className={mobileMoreOpen ? 'is-active' : ''}><i className="fa-solid fa-grip"></i><span>Mazeed</span></button>
                </nav>
                {mobileMoreOpen && <div className="zx-sheet-wrap" onMouseDown={e => { if (e.target === e.currentTarget) { setMobileMoreOpen(false); setMobileEditScreens(false); } }}>
                  <div className="zx-sheet">
                    <div className="zx-sheet-grab"></div>
                    <div className="zx-user" style={{ background:'#f2f6fa' }}>
                      <div className="zx-avatar">{String(currentUser?.user || 'ZW').slice(0, 2)}</div>
                      <div className="zx-user-text"><strong style={{ color:'#0f2133' }}>{currentUser?.user}</strong>{currentUser?.master ? <span className="is-master" style={{ color:'#b45309' }}><i className="fa-solid fa-crown mr-1"></i>Master Admin</span> : <span style={{ color:'#5c7186' }}>{currentUser?.role}</span>}</div>
                      <button type="button" className="zx-logout" title="Logout" onClick={() => { setMobileMoreOpen(false); handleLogout(); }}><i className="fa-solid fa-right-from-bracket"></i></button>
                    </div>
                    <div className={`zx-sync-card ${syncTone}`}><i className="fa-solid fa-cloud"></i><div><strong>{cloudStatus}</strong><span>{cloudLastSync ? `Aakhri sync: ${new Date(cloudLastSync).toLocaleString()}` : 'Abhi sync nahi hua'}{pending ? ` · ${pending} entries baqi` : ''}</span></div>{isCloudOnline && <button type="button" onClick={() => connectFirebaseAndSync(true)}>Abhi Sync</button>}</div>
                    {!mobileEditScreens ? <>
                      <div className="zx-sheet-head"><b>Meri Screens</b><button type="button" onClick={() => setMobileEditScreens(true)}><i className="fa-solid fa-sliders mr-1"></i>Chunein</button></div>
                      <div className="zx-sheet-grid">
                        {mine.map(item => <button type="button" key={`ms-${item.id}`} onClick={() => { openNavItem(item); setMobileMoreOpen(false); }} className={isNavItemActive(item) ? 'is-active' : ''}><i className={`fa-solid ${item.icon}`}></i><span>{item.label}</span></button>)}
                      </div>
                    </> : <>
                      <div className="zx-sheet-head"><b>Mobile pe kya dikhe?</b><button type="button" onClick={() => setMobileEditScreens(false)}>Ho gaya</button></div>
                      <p className="text-[11px] text-slate-500 font-semibold mb-2">Pehli 4 screens neeche tabs mein aayengi. {Array.isArray(me.mobileScreens) && me.mobileScreens.length ? 'Admin ne jo screens di hain unhi mein se chunein.' : ''}</p>
                      <div className="space-y-1.5">
                        {assigned.map(item => { const on = mine.some(x => x.id === item.id); return <label key={`pick-${item.id}`} className={`zx-pick ${on ? 'is-on' : ''}`}><input type="checkbox" checked={on} onChange={() => togglePersonal(item.id)} /><i className={`fa-solid ${item.icon}`}></i><span>{item.label}</span></label>; })}
                      </div>
                    </>}
                  </div>
                </div>}
              </>
            );
          })()}

          <aside className="neer-sidebar neer-topnav neer-mobile-topbar w-full text-white flex flex-col shrink-0 shadow-lg z-30">
            <div className="px-4 py-3 border-b border-white/20 flex items-center gap-3">
              <span className="text-sky-500 text-2xl"><i className="fa-solid fa-droplet text-sky-400"></i></span>
              <div>
                <h1 className="text-lg font-bold text-white leading-none">{companySettings?.softwareName || 'Zahi Water Management'}</h1>
                <span className="text-[10px] text-white/90 font-semibold uppercase flex items-center gap-1 mt-1">
                  {isCloudOnline ? 'Live Online  -  Smart Water Plant Management' : (companySettings?.tagline || 'Smart Water Plant Management Software')}
                </span>
              </div>
            </div>

            <div className="absolute right-36 top-2 hidden lg:flex px-3 py-2 bg-white/10 rounded-xl items-center gap-3 border border-white/20 max-w-[210px]">
              <div className="w-10 h-10 rounded-full bg-sky-600 flex items-center justify-center font-bold text-white uppercase text-sm">
                {currentUser?.user.substring(0, 2)}
              </div>
              <div>
                <p className="text-sm font-semibold text-white leading-none capitalize">{currentUser?.user}</p>
                <span className="text-[10px] text-sky-400 font-bold uppercase flex items-center gap-1 mt-1 font-semibold">
                  <i className={`fa-solid ${currentUser?.master ? 'fa-crown' : 'fa-shield'}`}></i> {currentUser?.master ? 'Master Admin' : `${currentUser?.role} Account`}
                </span>
              </div>
            </div>

            <nav className="neer-topnav-scroll neer-desktop-nav flex gap-1 px-3 py-2 overflow-x-auto border-b border-white/20">
              {NAV_SECTIONS.map(section => {
                const sectionItems = PRIMARY_NAV_ITEMS.filter(item => item.section === section).filter(canOpenNavItem);
                if (!sectionItems.length) return null;
                return (
                  <div key={section} className="flex items-center gap-1 pr-2 mr-1 border-r border-white/10 last:border-r-0">
                    <span className="mu-nav-section-label hidden xl:inline text-[8px] uppercase tracking-wider text-white/50 font-black px-1">{section}</span>
                    {sectionItems.map(item => (
                      <button key={`main-${item.id}`} onClick={() => openNavItem(item)} className={`px-3 py-2 rounded-lg text-xs font-black transition whitespace-nowrap ${isNavItemActive(item) ? 'bg-white text-slate-800 shadow' : 'text-white hover:bg-white/15'}`}>
                        <i className={`fa-solid ${item.icon} mr-1.5`}></i>{item.label}
                      </button>
                    ))}
                  </div>
                );
              })}
            </nav>

            <div className="absolute right-3 top-2.5 hidden lg:block">
              <button onClick={handleLogout} className="px-4 py-3 bg-white text-slate-800 text-xs font-black rounded-xl transition flex items-center justify-center gap-2 border border-white/80 shadow-sm">
                <i className="fa-solid fa-right-from-bracket"></i> Logout
              </button>
            </div>
          </aside>

          <nav className="neer-mobile-bottom-nav">
            {MOBILE_NAV_ITEMS.filter(canOpenNavItem).map(item => (
              <button key={`mobile-${item.id}`} type="button" onClick={() => openNavItem(item)} className={isNavItemActive(item) ? 'active' : ''}>
                <i className={`fa-solid ${item.icon}`}></i>
                <span>{item.id === 'daily-checkin' ? 'Route' : item.id === 'dispatch' ? 'POS' : item.id === 'ledger' ? 'Ledger' : item.label.split(' ')[0]}</span>
              </button>
            ))}
          </nav>

          {quickActionOpen && (
            <div className="fixed inset-0 z-[210] bg-slate-950/55 backdrop-blur-sm flex items-start justify-center p-4 pt-20" onMouseDown={e=>{ if(e.target===e.currentTarget) setQuickActionOpen(false); }}>
              <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden animate-fadeIn">
                <div className="p-4 border-b bg-slate-50 flex items-center gap-3">
                  <i className="fa-solid fa-bolt text-sky-600"></i>
                  <input autoFocus value={quickActionSearch} onChange={e=>setQuickActionSearch(e.target.value)} placeholder="Quick action: sale, customer, payment, backup..." className="flex-1 bg-white border rounded-xl px-3 py-2 text-sm font-bold outline-none focus:border-sky-500"/>
                  <span className="hidden sm:inline text-[10px] font-black text-slate-400">Ctrl+K</span>
                  <button type="button" onClick={()=>setQuickActionOpen(false)} className="w-9 h-9 rounded-xl bg-white border text-slate-500"><i className="fa-solid fa-xmark"></i></button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 max-h-[60vh] overflow-y-auto">
                  {QUICK_ACTION_ITEMS.map(action => (
                    <button key={action.id} type="button" onClick={()=>{ setQuickActionOpen(false); setQuickActionSearch(''); action.run?.(); }} className="text-left border rounded-xl p-3 hover:bg-sky-50 hover:border-sky-200 transition flex items-center gap-3">
                      <span className="w-10 h-10 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center"><i className={`fa-solid ${action.icon}`}></i></span>
                      <span className="min-w-0"><strong className="block text-sm text-slate-800 truncate">{action.label}</strong><span className="block text-[10px] text-slate-400 font-bold truncate">{action.description}</span></span>
                    </button>
                  ))}
                  {QUICK_ACTION_ITEMS.length === 0 && <div className="col-span-full py-10 text-center text-xs text-slate-400 font-bold">No permitted action found.</div>}
                </div>
                <div className="px-4 py-2 bg-slate-50 border-t text-[10px] text-slate-500 font-bold flex flex-wrap gap-3">
                  <span>Ctrl+S Save</span><span>Ctrl+P Print</span><span>Ctrl+F Search</span><span>Ctrl+D Dashboard</span><span>Esc Close</span>
                </div>
              </div>
            </div>
          )}

          <main className={`neer-main flex-1 flex flex-col min-w-0 bg-slate-50 overflow-y-auto ${activeTab === 'dispatch' ? 'sales-mode' : ''}`}>
            <header className={activeTab === 'dashboard' ? 'hidden' : 'bg-white border-b border-slate-200 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3'}>
              <div>
                <h2 className="text-xl font-bold text-slate-800">
                  {activeTab === 'daily-checkin' && 'Daily Delivery Route Sheet'}
                  {activeTab === 'dashboard' && 'Dashboard'}
                  {activeTab === 'customers' && 'Customers'}
                  {activeTab === 'gallon-ledger' && 'Empty Jars Registry'}
                  {activeTab === 'dispatch' && 'Delivery Dispatch & Counter POS Sales Desk'}
                  {activeTab === 'inventory' && 'Inventory & Stock Control'}
                  {activeTab === 'store' && 'Store / Raw Material Inventory'}
                  {activeTab === 'suppliers' && 'Suppliers, Purchases & Payables'}
                  {activeTab === 'wholesale' && 'Wholesale'}
                  {activeTab === 'ledger' && 'Payments / Ledger'}
                  {activeTab === 'monthly-bill' && 'Mahana Bill'}
                  {activeTab === 'products' && 'Product Catalog'}
                  {activeTab === 'expenses' && 'Expenditures General Ledger'}
                  {activeTab === 'riders' && 'Rider Registry & Details'}
                  {activeTab === 'staff-cash-handovers' && 'Staff & Rider Cash Desk'}
                  {activeTab === 'reports' && 'Business Reports & Statements'}
                  {activeTab === 'staff' && (settingsSubTab === 'staff-permissions' ? 'Staff & Permissions' : 'Settings')}
                  {activeTab === 'danger-zone' && 'Admin Control Panel'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 font-semibold">
                  Logged in as <strong className="capitalize text-sky-600">{currentUser?.user} ({currentUser?.role})</strong>.
                </p>
              </div>

              <div className="flex flex-wrap gap-2 items-center">
                <div className="relative w-full sm:w-72">
                  <i className="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-slate-400"></i>
                  <input data-global-search="true" value={globalSearch} onChange={e => { setGlobalSearch(e.target.value); setGlobalSearchOpen(true); }} onFocus={() => setGlobalSearchOpen(true)} placeholder="Search customer, phone, invoice, supplier..." className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg bg-slate-50 text-xs font-semibold outline-none focus:border-sky-500 focus:bg-white" />
                  {globalSearchOpen && globalSearch.trim().length >= 2 && (
                    <div className="absolute top-10 right-0 z-[120] w-full sm:w-[430px] bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
                      <div className="px-3 py-2 bg-slate-50 border-b flex justify-between text-[10px] font-black text-slate-500 uppercase"><span>Universal Search</span><button type="button" onClick={()=>setGlobalSearchOpen(false)}><i className="fa-solid fa-xmark"></i></button></div>
                      <div className="max-h-80 overflow-y-auto">
                        {globalSearchResults.map(result => <button type="button" key={`${result.type}-${result.id}`} onClick={() => handleGlobalSearchOpen(result)} className="w-full text-left px-3 py-2.5 border-b hover:bg-sky-50 flex items-center justify-between gap-3">
                          <span className="min-w-0"><strong className="block text-xs text-slate-800 truncate">{result.title}</strong><span className="block text-[10px] text-slate-400 truncate">{result.detail}</span></span><span className="shrink-0 text-[9px] font-black text-sky-700 bg-sky-50 px-2 py-1 rounded">{result.type}</span>
                        </button>)}
                        {globalSearchResults.length === 0 && <div className="p-8 text-center text-xs text-slate-400">No record found</div>}
                      </div>
                    </div>
                  )}
                </div>
                <label className="flex items-center gap-2 px-3 py-2 rounded-lg border bg-white text-[10px] font-black text-slate-600"><input type="checkbox" checked={compactTables} onChange={e=>setCompactTables(e.target.checked)} /> Compact Tables</label>
                {currentUser?.role === 'Admin' && (
                  <button onClick={handleRevertDayClose} className="bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold px-4 py-2 rounded-lg transition text-xs flex items-center gap-1.5 shadow-sm">
                    <i className="fa-solid fa-rotate-left"></i> Revert Previous Day
                  </button>
                )}
                {!isStaffSession && (
                  <button onClick={handleTriggerDayClose} className="bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold px-4 py-2 rounded-lg transition text-xs flex items-center gap-1.5 shadow-sm">
                    <i className="fa-solid fa-check"></i> Close Active Day
                  </button>
                )}
              </div>
            </header>

            <div className={`${activeTab === 'dashboard' ? 'p-0' : 'p-3 sm:p-4 lg:p-5 space-y-4'} flex-1`}>
              {activeTab === 'dispatch' && (
                <div className="grid grid-cols-2 gap-2 max-w-xl bg-white border border-slate-200 rounded-xl p-2 shadow-sm">
                  <button onClick={() => setSalesDeskMode('dispatch')} className={`px-4 py-3 rounded-lg text-xs font-black ${salesDeskMode === 'dispatch' ? 'bg-sky-600 text-white shadow' : 'bg-slate-50 text-slate-600'}`}><i className="fa-solid fa-truck mr-2"></i>Delivery Dispatch</button>
                  <button onClick={() => setSalesDeskMode('counter')} className={`px-4 py-3 rounded-lg text-xs font-black ${salesDeskMode === 'counter' ? 'bg-sky-600 text-white shadow' : 'bg-slate-50 text-slate-600'}`}><i className="fa-solid fa-cash-register mr-2"></i>Counter POS</button>
                </div>
              )}
              
              {/* TAB 1: DAILY ROUTE CHECKIN SHEET */}
              {activeTab === 'daily-checkin' && (() => {
                const q = routeSearch.trim().toLowerCase();
                const qDigits = q.replace(/\D/g, '');
                const activeProducts = products.filter(product => (product.status || (product.active === false ? 'Inactive' : 'Active')) === 'Active');
                const list = sortedRouteCustomers
                  .filter(c => routeView === 'all' || (routeView === 'done' ? c.isProcessed : !c.isProcessed))
                  .filter(c => !q || String(c.name || '').toLowerCase().includes(q) || String(c.address || '').toLowerCase().includes(q) || (qDigits.length >= 3 && String(c.phone || '').replace(/\D/g, '').includes(qDigits)));
                const doneCount = sortedRouteCustomers.filter(c => c.isProcessed).length;
                const pendingCount = sortedRouteCustomers.length - doneCount;
                const routeCount = (route) => customers.filter(c => c.activeStatus && (route === 'All' || c.area === route)).length;
                const routeDoneCount = (route) => customers.filter(c => c.activeStatus && (route === 'All' || c.area === route) && processedOrdersMap[c.id]).length;
                const canCancel = currentUser?.role !== 'Staff';
                const statusBadge = (info) => info.status === 'Cancelled' ? ['Cancel', 'zx-status-off'] : info.paymentStatus === 'Received' ? ['Cash', 'zx-status-done'] : info.paymentStatus === 'Online' || info.paymentMethod === 'Online' ? ['Online', 'zx-status-done'] : ['Udhaar', 'zx-status-wait'];
                return (
                  <div className="zx-dash animate-fadeIn">
                    <div className="zx-rs-top">
                      <section className="zx-hero-main" style={{ padding:'20px 24px' }}>
                        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                          <div>
                            <p className="zx-hero-greet"><i className="fa-solid fa-route mr-1"></i>Daily Route Sheet</p>
                            <h2 className="zx-hero-title" style={{ fontSize:24 }}>{selectedCheckinRoute === 'All' ? 'Tamam Routes' : selectedCheckinRoute}</h2>
                            <div className="zx-hero-meta"><span className="zx-pill"><i className="fa-solid fa-calendar-day"></i>{checkinDate}</span><span className="zx-pill"><i className="fa-solid fa-circle-check"></i>{routeProgressStats.completed} / {routeProgressStats.total} mukammal</span>{canViewDashboardRevenue && <><span className="zx-pill"><i className="fa-solid fa-money-bill"></i>Cash Rs {Number(routeProgressStats.cash || 0).toLocaleString()}</span><span className="zx-pill"><i className="fa-solid fa-file-invoice-dollar"></i>Udhaar Rs {Number(routeProgressStats.udhaar || 0).toLocaleString()}</span></>}</div>
                          </div>
                          <div className="bg-white rounded-2xl p-3 text-slate-800 min-w-[240px] shadow-lg">
                            <label className="block text-[10px] font-black uppercase text-sky-700 mb-1"><i className="fa-solid fa-motorcycle mr-1"></i>Aaj ka Rider (sab ke liye)</label>
                            <select value={selectedRouteRiderId} onChange={e => setSelectedRouteRiderId(e.target.value)} className="w-full border border-sky-200 rounded-lg px-2 py-2 text-sm font-bold">
                              <option value="">-- Har order pe chunein --</option>
                              {activeRiders.map(rider => <option key={rider.id} value={rider.id}>{rider.name}{rider.vehicle ? ` (${rider.vehicle})` : ''}</option>)}
                            </select>
                          </div>
                        </div>
                        <div className="relative z-10 mt-4 h-2.5 rounded-full bg-white/20 overflow-hidden"><div className="h-full rounded-full bg-white transition-all duration-500" style={{ width:`${routeProgressStats.percent || 0}%` }}></div></div>
                      </section>
                    </div>

                    <div className="zx-card mt-4">
                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {['All', ...routesList].map(route => { const total = routeCount(route); const done = routeDoneCount(route); const active = selectedCheckinRoute === route; return (
                          <button type="button" key={route} onClick={() => setSelectedCheckinRoute(route)} className={`zx-chip ${active ? 'is-active' : ''}`}>
                            <span>{route === 'All' ? 'Tamam Routes' : route}</span><b>{done}/{total}</b>
                          </button>
                        ); })}
                      </div>
                      <div className="flex flex-col lg:flex-row gap-3 mt-3 lg:items-center">
                        <div className="relative flex-1"><i className="fa-solid fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-sky-600"></i><input value={routeSearch} onChange={e => setRouteSearch(e.target.value)} placeholder="Customer ka naam, number ya address…" className="w-full pl-10 pr-3 py-2.5 border rounded-xl text-sm" /></div>
                        <div className="zx-seg">
                          {[['pending', `Baqi (${pendingCount})`], ['done', `Ho gaye (${doneCount})`], ['all', 'Sab']].map(([key, label]) => <button type="button" key={key} onClick={() => setRouteView(key)} className={routeView === key ? 'is-active' : ''}>{label}</button>)}
                        </div>
                        <button type="button" onClick={handleBulkRouteCheckin} className="bg-emerald-600 text-white font-black px-4 py-2.5 rounded-xl text-xs whitespace-nowrap" title="Jin par tick hai un sab ki Cash delivery confirm"><i className="fa-solid fa-check-double mr-1"></i>Tick wale Confirm</button>
                      </div>
                    </div>

                    <div className="zx-rs-list mt-4">
                      <div className="zx-rs-head"><span></span><span>Customer</span><span>Product</span><span className="text-center">Bottles</span><span className="text-center">Khali wapas</span><span>Rider</span><span className="text-right">Raqam</span><span className="text-center">Payment</span></div>
                      {list.map(cust => {
                        const config = checkinStates[cust.id] || { productId:'prod-19l', qty:1, returnedEmpties:1, paymentStatus:'Received', selected:true };
                        const selectedProd = products.find(p => p.id === config.productId);
                        const totalLineCost = selectedProd ? selectedProd.retail * config.qty : 0;
                        const pendingOrder = pendingOrdersMap[cust.id];
                        const info = cust.processedInfo;
                        const customerCell = (
                          <div className="zx-rs-cust">
                            <button type="button" onClick={() => zxOpenKhata(cust)} className="zx-rs-name" title="Khata kholein">{cust.name}</button>
                            <span className="zx-rs-sub">{cust.phone || '-'} · {cust.address || cust.area || ''}</span>
                            <span className="zx-rs-badges">
                              <span className={Number(cust.creditBalance) > 0 ? 'is-due' : ''}>Udhaar Rs {Number(cust.creditBalance || 0).toLocaleString()}</span>
                              <span className={Number(cust.emptyGallons) > 0 ? 'is-jar' : ''}><i className="fa-solid fa-recycle"></i>{Number(cust.emptyGallons) || 0} khali</span>
                            </span>
                          </div>
                        );
                        if (cust.isProcessed) {
                          const [label, tone] = statusBadge(info || {});
                          return (
                            <div key={cust.id} className="zx-rs-row is-done">
                              <span className="zx-rs-check is-done"><i className="fa-solid fa-check"></i></span>
                              {customerCell}
                              <span className="zx-rs-cell font-bold">{products.find(p => p.id === info?.product)?.name || '-'}</span>
                              <span className="zx-rs-cell text-center font-black">{Number(info?.qty) || 0}</span>
                              <span className="zx-rs-cell text-center text-slate-400">✓</span>
                              <span className="zx-rs-cell">{info?.riderName ? <span className="zx-rider"><i className="fa-solid fa-motorcycle"></i>{info.riderName}</span> : '-'}</span>
                              <span className="zx-rs-cell text-right font-black">Rs {Number(info?.totalBill || 0).toLocaleString()}</span>
                              <span className="zx-rs-actions">
                                <span className={`zx-status ${tone}`}>{label}</span>
                                <a href={getWhatsAppShareLink(cust, cust.processedInfo)} target="_blank" rel="noopener noreferrer" title="WhatsApp bill" className="zx-icon-btn is-green shadow transition-all duration-200"><i className="fa-brands fa-whatsapp"></i></a>
                                {currentUser.role === 'Admin' && <button type="button" title="Settlement wapas (revert)" className="zx-icon-btn" onClick={() => { const orderToDelete = [...orders, ...archivedOrders].find(o => o?.customerId === cust.id && o?.date === checkinDate); if (orderToDelete) handleRevertOrder(orderToDelete); }}><i className="fa-solid fa-rotate-left"></i></button>}
                              </span>
                            </div>
                          );
                        }
                        if (pendingOrder) {
                          return (
                            <div key={cust.id} className="zx-rs-row is-pending">
                              <span className="zx-rs-check"><i className="fa-solid fa-hourglass-half text-amber-500"></i></span>
                              {customerCell}
                              <span className="zx-rs-cell font-bold" style={{ gridColumn:'span 4' }}><span className="zx-status zx-status-wait mr-2">Dispatch pending</span>{products.find(p => p.id === pendingOrder.product)?.name} × {pendingOrder.qty}</span>
                              <span className="zx-rs-cell text-right font-black">Rs {Number(pendingOrder.totalBill || 0).toLocaleString()}</span>
                              <span className="zx-rs-actions"><button type="button" onClick={() => startOrderSettlement(pendingOrder)} className="zx-pay is-amber" style={{ width:'100%' }}>Settle Karein</button></span>
                            </div>
                          );
                        }
                        return (
                          <div key={cust.id} className={`zx-rs-row ${config.selected ? '' : 'is-off'}`}>
                            <label className="zx-rs-check" title="Bulk confirm ke liye tick"><input type="checkbox" checked={!!config.selected} onChange={() => updateIndividualCheckinState(cust.id, 'selected', !config.selected)} /></label>
                            {customerCell}
                            <span className="zx-rs-cell"><select value={config.productId} onChange={e => updateIndividualCheckinState(cust.id, 'productId', e.target.value)} className="w-full border rounded-lg px-2 py-2 text-xs font-bold">{activeProducts.map(p => <option key={p.id} value={p.id}>{p.name} (Rs {p.retail})</option>)}</select></span>
                            <span className="zx-rs-cell"><span className="zx-step"><button type="button" onClick={() => updateIndividualCheckinState(cust.id, 'qty', Math.max(1, config.qty - 1))}>−</button><b>{config.qty}</b><button type="button" onClick={() => updateIndividualCheckinState(cust.id, 'qty', config.qty + 1)}>+</button></span></span>
                            <span className="zx-rs-cell">{config.productId === 'prod-19l' ? <span className="zx-step is-jar"><button type="button" onClick={() => updateIndividualCheckinState(cust.id, 'returnedEmpties', Math.max(0, config.returnedEmpties - 1))}>−</button><b>{config.returnedEmpties}</b><button type="button" onClick={() => updateIndividualCheckinState(cust.id, 'returnedEmpties', config.returnedEmpties + 1)}>+</button></span> : <span className="block text-center text-slate-300">—</span>}</span>
                            <span className="zx-rs-cell"><select value={config.riderId || selectedRouteRiderId} onChange={e => updateIndividualCheckinState(cust.id, 'riderId', e.target.value)} className={`w-full border rounded-lg px-2 py-2 text-xs font-bold ${(config.riderId || selectedRouteRiderId) ? '' : 'border-amber-300 bg-amber-50'}`}><option value="">Rider chunein</option>{activeRiders.map(rider => <option key={rider.id} value={rider.id}>{rider.name}</option>)}</select></span>
                            <span className="zx-rs-cell text-right font-black text-sky-700">Rs {totalLineCost.toLocaleString()}</span>
                            <span className="zx-rs-actions">
                              <button type="button" onClick={() => handleInstantDeliveryConfirm(cust, 'Received')} className="zx-pay is-green" title="Cash mil gaya">Cash</button>
                              <button type="button" onClick={() => handleInstantDeliveryConfirm(cust, 'Online')} className="zx-pay is-blue" title="Online payment">Online</button>
                              <button type="button" onClick={() => handleInstantDeliveryConfirm(cust, 'Pending')} className="zx-pay is-rose" title="Udhaar mein daalein">Udhaar</button>
                              <button type="button" title={canCancel ? 'Aaj delivery nahi (cancel)' : 'Cancel ke liye Admin permission chahiye'} onClick={() => canCancel ? handleInstantDeliveryConfirm(cust, 'Cancelled') : triggerToast('Admin permission required to cancel delivery visits!', 'error')} className={`zx-icon-btn ${canCancel ? '' : 'opacity-40'}`}><i className="fa-solid fa-ban"></i></button>
                            </span>
                          </div>
                        );
                      })}
                      {!list.length && <div className="zx-empty" style={{ padding:'50px 10px' }}><i className={`fa-solid ${routeView === 'pending' && sortedRouteCustomers.length ? 'fa-circle-check text-emerald-400' : 'fa-route'}`}></i>{routeView === 'pending' && sortedRouteCustomers.length ? 'Shabash! Is route ki saari deliveries ho gayin.' : q ? 'Is naam/number se koi customer nahi mila.' : 'Is route mein koi active customer nahi.'}</div>}
                    </div>
                  </div>
                );
              })()}

              {/* TAB 2: ACTIVE DISPATCH SYSTEM */}
              {activeTab === 'dispatch' && salesDeskMode === 'dispatch' && (
                <div className="neer-admin-panel sales-desk-compact space-y-3 animate-fadeIn font-semibold text-slate-700">
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    
                    {/* Left Sidebar Layout */}
                    <div className="space-y-6 h-fit">
                      
                      {/* CARD 1: Quick Register Customer */}
                      {false && (
                      <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm">
                        <h3 className="text-base font-bold text-sky-900 mb-3 flex items-center gap-2 border-b border-slate-100 pb-3">
                          <i className="fa-solid fa-user-plus text-sky-600"></i> Quick Register Customer
                        </h3>
                        <form onKeyDown={handleEnterMoveNext} onSubmit={handleDispatchQuickRegister} className="space-y-3 text-xs">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Customer Name *</label>
                            <input 
                              type="text" 
                              value={quickRegName}
                              onChange={e => setQuickRegName(e.target.value)}
                              placeholder="e.g. Muhammad Kamran" 
                              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:border-sky-500 font-semibold bg-slate-50 focus:bg-white" 
                              required 
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Mobile Number *</label>
                            <input 
                              type="text" 
                              value={quickRegPhone}
                              onChange={e => setQuickRegPhone(e.target.value)}
                              placeholder="e.g. 0300-1234567" 
                              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:border-sky-500 font-semibold bg-slate-50 focus:bg-white" 
                              required 
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Address *</label>
                            <input 
                              type="text" 
                              value={quickRegAddress}
                              onChange={e => setQuickRegAddress(e.target.value)}
                              placeholder="e.g. Shop 12, Gali 2, Bazar" 
                              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:border-sky-500 font-semibold bg-slate-50 focus:bg-white" 
                              required 
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Route Area *</label>
                              <input 
                                type="text" 
                                value={quickRegRoute}
                                onChange={e => handleQuickRegRouteSuggest(e.target.value)}
                                placeholder="e.g. Gulberg" 
                                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:border-sky-500 font-semibold bg-slate-50 focus:bg-white" 
                                required 
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Starting Jars</label>
                              <input 
                                type="number" 
                                min="0"
                                value={quickRegEmpties}
                                onChange={e => setQuickRegEmpties(e.target.value)}
                                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:border-sky-500 font-bold bg-slate-50 focus:bg-white" 
                              />
                            </div>
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1"><i className="fa-solid fa-box text-sky-600 mr-1"></i>Default Delivery Product *</label>
                            <select value={quickRegProductId} onChange={e => setQuickRegProductId(e.target.value)} className="w-full px-3 py-2 border border-sky-200 rounded-lg text-xs bg-white font-bold" required>
                              {products.filter(product => (product.status || (product.active === false ? 'Inactive' : 'Active')) === 'Active').map(product => <option key={product.id} value={product.id}>{product.name}  -  Rs. {product.retail}</option>)}
                            </select>
                          </div>
                          
                          <button type="submit" className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 rounded-lg transition text-xs flex items-center justify-center gap-1.5 shadow-sm mt-4">
                            <i className="fa-solid fa-circle-check"></i> Register Customer Profile
                          </button>
                        </form>
                      </div>
                      )}

                      {/* CARD 2: Book Delivery Dispatch */}
                      <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm">
                        <h3 className="text-base font-bold text-sky-900 mb-4 flex items-center gap-2 border-b border-slate-100 pb-3">
                          <i className="fa-solid fa-truck"></i> Book Delivery Dispatch
                        </h3>
                        
                        <form onKeyDown={handleEnterMoveNext} onSubmit={handleCreateManualOrder} className="space-y-4 text-xs">
                          <div className="relative">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Smart Profile Search</label>
                            <div className="relative">
                              <i className="fa-solid fa-magnifying-glass text-slate-400 absolute left-3 top-3"></i>
                              <input 
                                type="text" 
                                value={manualPhone} 
                                onChange={e => handleManualPhoneChange(e.target.value)} 
                                onKeyDown={handleManualKeyDown}
                                placeholder="Search by name or phone..." 
                                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:border-sky-505 font-semibold bg-white" 
                                required 
                              />
                            </div>
                            
                            {/* Smart Autocomplete Dropdown */}
                            {showManualSugg && manualSuggestions.length > 0 && (
                              <div className="absolute left-0 right-0 bg-white border rounded-xl shadow-2xl max-h-56 overflow-y-auto mt-1 divide-y z-[60] border-slate-200 animate-fadeIn">
                                {manualSuggestions.map((s, idx) => (
                                  <div 
                                    key={s.id} 
                                    onClick={() => selectCustomerSugg(s)} 
                                    className={`p-3 text-xs cursor-pointer transition flex items-center justify-between ${activeSuggIdx === idx ? 'bg-sky-50 text-sky-900 font-bold' : 'hover:bg-slate-50'}`}
                                  >
                                    <div className="flex flex-col gap-0.5 max-w-[70%]">
                                      <strong className="text-slate-800 text-xs">{s.name}</strong>
                                      <span className="text-[10px] text-slate-400">{s.phone}</span>
                                      <span className="text-[10px] text-slate-500 truncate"><i className="fa-solid fa-location-dot text-slate-400 mr-1"></i>{s.address}</span>
                                    </div>
                                    <div className="text-right shrink-0">
                                      <span className="block text-[10px] text-rose-600 font-black">Rs. {s.creditBalance}</span>
                                      <span className="block text-[9px] text-amber-600 font-extrabold">{s.emptyGallons || 0} Empty Jars</span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                            {manualName && (
                              <div className="mt-2 bg-sky-50 border border-sky-100 rounded-lg p-2 text-[10px]">
                                <span className="block font-black text-sky-900">Selected: {manualName}</span>
                                <span className="block text-slate-600">Phone: {manualPhone || 'No phone'} - Area: {manualRouteArea || 'General Route'}</span>
                              </div>
                            )}
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Delivery Address Details</label>
                            <input 
                              type="text" 
                              value={manualAddress} 
                              onChange={e => setManualAddress(e.target.value)} 
                              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-slate-50 focus:bg-white" 
                              required 
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1"><i className="fa-solid fa-box-open text-sky-600 mr-1"></i>Delivery Product *</label>
                            <select value={orderProdId} onChange={e => setOrderProdId(e.target.value)} className="w-full px-3 py-2 border border-sky-200 rounded-lg text-xs bg-white font-bold" required>
                              {products.map(product => <option key={product.id} value={product.id}>{product.name}  -  Rs. {product.retail}</option>)}
                            </select>
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1"><i className="fa-solid fa-motorcycle text-sky-600 mr-1"></i>Assign Rider Later</label>
                            <select value={manualRiderId} onChange={e => setManualRiderId(e.target.value)} className="w-full px-3 py-2 border border-sky-200 rounded-lg text-xs bg-white font-bold focus:border-sky-500 outline-none">
                              <option value="">Unassigned Rider</option>
                              {activeRiders.map(rider => <option key={rider.id} value={rider.id}>{rider.name}{rider.vehicle ? `  -  ${rider.vehicle}` : ''}</option>)}
                            </select>
                            <p className="text-[10px] text-slate-400 mt-1">Order pehle book ho jayega; rider dispatch log me baad me assign kar sakte hain.</p>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Route Area</label>
                              <input 
                                type="text" 
                                value={manualRouteArea} 
                                onChange={e => handleDispatchRouteAreaChange(e.target.value)} 
                                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-slate-50 focus:bg-white" 
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Paid Quantity</label>
                              <input 
                                type="number" 
                                min="1" 
                                value={orderQty} 
                                onChange={e => setOrderQty(e.target.value)} 
                                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-bold bg-slate-50 focus:bg-white" 
                                required 
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-amber-700 uppercase mb-1">Free / Scheme Qty</label>
                              <input type="number" min="0" step="1" value={orderFreeQty} onChange={e=>setOrderFreeQty(e.target.value)} className="w-full px-3 py-2 border border-amber-200 rounded-lg text-xs font-bold bg-amber-50 focus:bg-white" />
                            </div>
                          </div>

                          <button type="submit" className="w-full bg-sky-600 hover:bg-sky-700 text-white font-bold py-2 rounded-lg transition text-xs flex items-center justify-center gap-2">
                            <i className="fa-solid fa-plus text-xs"></i> Book Dispatch Schedule
                          </button>
                        </form>
                      </div>
                    </div>

                    {/* Right column: Dispatch Log */}
                    <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm lg:col-span-2 flex flex-col">
                      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-4">
                        <h3 className="text-base font-bold text-slate-800">Supply & Delivery Log</h3>
                        <select value={deliveryFilter} onChange={e => setDeliveryFilter(e.target.value)} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none font-semibold">
                          <option value="All">All Dispatches</option>
                          <option value="Pending">Pending</option>
                          <option value="Delivered">Delivered</option>
                        </select>
                      </div>

                      <div className="overflow-x-auto border border-slate-200 rounded-lg">
                        <table className="w-full text-sm text-left text-slate-600 border-collapse neer-responsive-table">
                          <thead className="bg-slate-50 text-xs text-slate-700 uppercase font-semibold border-b">
                            <tr>
                              <th className="px-4 py-3">Customer</th>
                              <th className="px-4 py-3">Bottle Detail</th>
                              <th className="px-4 py-3">Rider / Schedule</th>
                              <th className="px-4 py-3 text-center">Status</th>
                              <th className="px-4 py-3 text-center">Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {activeDispatches.map(o => (
                              <tr key={o.id} className="border-b hover:bg-slate-50 text-xs">
                                <td className="px-4 py-3 font-bold text-slate-800">{o.customerName}</td>
                                <td className="px-4 py-3">{o.qty}x Jar/Bottle</td>
                                <td className="px-4 py-3 min-w-[180px]">
                                  {o.status === 'Pending' ? (
                                    <select value={o.riderId || ''} onChange={e => handleAssignRider(o.id, e.target.value)} className="w-full border border-sky-200 rounded-lg px-2 py-1.5 text-[10px] font-bold bg-white outline-none">
                                      <option value="">Unassigned</option>
                                      {activeRiders.map(rider => <option key={rider.id} value={rider.id}>{rider.name}</option>)}
                                    </select>
                                  ) : (
                                    <div><span className="font-extrabold text-sky-800"><i className="fa-solid fa-motorcycle mr-1"></i>{o.riderName || 'Unassigned'}</span><span className="block text-[9px] text-slate-400 mt-0.5">{o.time}</span></div>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-center">
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${o.status === 'Delivered' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                    {o.status}
                                  </span>
                                </td>
                                <td className="px-4 py-3 text-center">
                                  {o.status === 'Pending' ? (
                                    <button onClick={() => startOrderSettlement(o)} className="bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 rounded text-[10px] font-extrabold">
                                      Settle
                                    </button>
                                  ) : (
                                    <div className="flex flex-wrap gap-1 justify-center">
                                      <button onClick={() => viewInvoiceCopy(o)} className="bg-slate-100 px-2 py-1 rounded text-[9px] font-black">View</button>
                                      <button onClick={() => reprintInvoiceCopy(o)} className="bg-sky-100 text-sky-700 px-2 py-1 rounded text-[9px] font-black">Reprint</button>
                                      <button onClick={() => downloadInvoicePDF(o)} className="bg-emerald-100 text-emerald-700 px-2 py-1 rounded text-[9px] font-black">PDF</button>
                                      <button onClick={() => openDuplicateInvoiceCopy(o)} className="bg-amber-100 text-amber-700 px-2 py-1 rounded text-[9px] font-black">Duplicate</button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: COUNTER POS DESK */}
              {activeTab === 'dispatch' && salesDeskMode === 'counter' && (
                <div className="sales-desk-compact space-y-3 animate-fadeIn font-semibold text-slate-700">
                  <div className="bg-slate-900 text-white rounded-xl px-5 py-4 flex items-center justify-between shadow-sm">
                    <div><h3 className="font-black"><i className="fa-solid fa-cart-shopping mr-2"></i>Counter POS Sale</h3><p className="text-[10px] text-slate-300 mt-1">Walk-in cash, online and udhaar billing in the same Sales Desk.</p></div>
                    <span className="bg-white/10 px-3 py-1 rounded-full text-[10px] font-black">POS-80</span>
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-7 bg-white rounded-xl p-6 border border-slate-200 shadow-sm flex flex-col">
                      <div className="border-b pb-4 mb-4">
                        <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                          <i className="fa-solid fa-barcode text-sky-600"></i> Catalog Quick Add
                        </h3>
                        <p className="text-xs text-slate-400 mt-1">Search catalog items to add directly to invoice roll.</p>
                      </div>

                      <div className="relative mb-6">
                        <i className="fa-solid fa-magnifying-glass text-slate-400 absolute left-3 top-3.5"></i>
                        <input 
                          type="text" 
                          placeholder="Search product code or name..." 
                          value={counterSearchQuery}
                          onChange={e => setCounterSearchQuery(e.target.value)}
                          className="w-full pl-10 pr-4 py-2.5 border border-slate-300 rounded-lg text-sm bg-slate-50 focus:bg-white focus:outline-none focus:border-sky-500 font-semibold"
                        />
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {(counterSearchQuery ? matchedCounterProducts : products.filter(product => (product.status || (product.active === false ? 'Inactive' : 'Active')) === 'Active')).map(prod => (
                          <button
                            key={prod.id}
                            type="button"
                            onClick={() => handleAddCounterProduct(prod)}
                            className="bg-slate-50 hover:bg-sky-50 hover:border-sky-300 border border-slate-200 rounded-xl p-3 text-left transition duration-150 flex flex-col justify-between min-h-[104px] cursor-pointer shadow-sm relative group"
                          >
                            <div>
                              <strong className="block text-[11px] font-black text-slate-700 group-hover:text-sky-800 leading-snug min-h-[28px] line-clamp-2">{prod.name}</strong>
                              <span className="text-[9px] text-slate-400 block mt-1 font-mono truncate">{prod.id}</span>
                            </div>
                            <div className="flex justify-between items-center w-full mt-2 border-t pt-1 border-dashed">
                              <span className="text-[11px] font-black text-sky-600 truncate">Rs. {Number(getUnitPrice(prod, prod.saleUnit || ((prod.unitType === 'Bottle' && getPackUnits(prod) === 1) ? 'Single' : 'Pack'))).toLocaleString()}</span>
                              <span className="w-6 h-6 shrink-0 rounded-full bg-sky-100 text-sky-600 flex items-center justify-center text-xs group-hover:bg-sky-600 group-hover:text-white transition">
                                <i className="fa-solid fa-plus"></i>
                              </span>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="lg:col-span-5 bg-white rounded-xl p-6 border border-slate-200 shadow-sm flex flex-col justify-between">
                      <div>
                        <div className="border-b pb-3 mb-4 flex justify-between items-center">
                          <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                            <i className="fa-solid fa-cart-shopping text-sky-600"></i> Active Invoice Roll
                          </h3>
                          <span className="bg-sky-100 text-sky-800 text-[10px] font-black px-2 py-0.5 rounded-full">
                            INV ID: #{invoiceCounter}
                          </span>
                        </div>

                        <div className="mb-4">
                          <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">Associate Account</label>
                          <select
                            value={counterCustId}
                            onChange={e => setCounterCustId(e.target.value)}
                            className="w-full text-xs font-semibold px-2 py-2 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-1 focus:ring-sky-500 bg-white"
                          >
                            <option value="">-- Generic Walk-In Customer --</option>
                            {customers.map(c => (
                              <option key={c.id} value={c.id}>{c.name} (Credit Balance: Rs. {c.creditBalance})</option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-3 max-h-60 overflow-y-auto mb-4 border-b pb-4">
                          {counterCart.length === 0 ? (
                            <div className="py-8 text-center text-slate-400 text-xs italic flex flex-col items-center gap-2 font-semibold">
                              <i className="fa-solid fa-cart-shopping text-2xl text-slate-200"></i>
                              Invoice cart is empty. Add products to check out.
                            </div>
                          ) : (
                            counterCart.map(item => (
                              <div key={item.id} className="flex items-center justify-between bg-slate-50 p-2.5 rounded-lg border border-slate-200/50 text-xs animate-fadeIn">
                                <div className="truncate pr-2">
                                  <strong className="block text-slate-800 truncate">{item.name}</strong>
                                  <span className="text-[10px] text-slate-400 font-mono">Rate: Rs. {item.retail}</span>
                                  <label className="flex items-center gap-1 mt-1 text-[9px] font-black text-amber-700">FREE / SCHEME
                                    <input type="number" min="0" step="1" value={Number(item.freeQty)||0} onChange={e=>handleUpdateCartFreeQty(item.id,e.target.value)} className="w-12 border border-amber-200 rounded px-1 py-0.5 bg-white text-center" />
                                  </label>
                                </div>

                                <div className="flex items-center gap-3 shrink-0">
                                  <div className="flex items-center bg-white rounded border border-slate-300">
                                    <button type="button" onClick={() => handleUpdateCartQty(item.id, item.qty - 1)} className="px-1.5 py-0.5 text-slate-500 hover:bg-slate-100 transition">
                                      <i className="fa-solid fa-minus text-[8px]"></i>
                                    </button>
                                    <span className="px-2 font-black text-slate-800 text-[11px]">{item.qty}</span>
                                    <button type="button" onClick={() => handleUpdateCartQty(item.id, item.qty + 1)} className="px-1.5 py-0.5 text-slate-500 hover:bg-slate-100 transition">
                                      <i className="fa-solid fa-plus text-[8px]"></i>
                                    </button>
                                  </div>
                                  <div className="text-right w-16">
                                    <strong className="text-slate-800 font-black">Rs. {getLineRevenue(item,item.retail)}</strong>
                                  </div>
                                  <button type="button" onClick={() => handleUpdateCartQty(item.id, 0)} className="text-slate-400 hover:text-red-500 p-1">
                                    <i className="fa-solid fa-xmark"></i>
                                  </button>
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      </div>

                      <form onKeyDown={handleEnterMoveNext} onSubmit={handleCounterSaleCheckout} className="space-y-4">
                        <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs space-y-2 font-semibold">
                          <div className="flex justify-between items-center text-slate-500">
                            <span>Invoiced Subtotal:</span>
                            <span className="font-semibold text-slate-700">Rs. {counterCartCalculations.subtotal}</span>
                          </div>
                          <div className="bg-white border border-sky-200 rounded-xl p-3">
                            <label className="block text-[10px] font-black uppercase text-slate-500 mb-2">
                              <i className="fa-solid fa-percent text-sky-600 mr-1"></i> Discount
                            </label>
                            <div className="flex gap-2">
                              <select value={counterDiscountMode} onChange={e => setCounterDiscountMode(e.target.value)} className="w-20 px-2 py-2 border rounded-lg bg-slate-50 text-xs font-black">
                                <option value="Rs">Rs</option>
                                <option value="%">%</option>
                              </select>
                              <input type="number" min="0" step="0.01" placeholder={counterDiscountMode === '%' ? '10%' : '0'} value={counterDiscount} onChange={e => setCounterDiscount(e.target.value)} className="flex-1 px-3 py-2 border rounded-lg text-right font-black focus:outline-none focus:ring-1 focus:ring-sky-500" />
                            </div>
                            <p className="mt-2 text-[10px] text-slate-500 font-bold">Applied Discount: Rs. {Number(counterCartCalculations.discountAmount || 0).toLocaleString()}</p>
                          </div>
                          <div className="border-t border-dashed my-2 pt-2 flex justify-between items-center text-sm font-black text-slate-800 font-bold">
                            <span>Net Total Invoice Bill:</span>
                            <span className="text-sky-600 text-base font-black">Rs. {counterCartCalculations.total}</span>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">Invoice Payment Allocation</label>
                          <select value={counterPaymentMethod} onChange={e => { setCounterPaymentMethod(e.target.value); if (e.target.value !== 'Received') setCounterTenderedAmount(''); }} className="w-full text-xs font-semibold px-2 py-2 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-1 focus:ring-sky-500 bg-white">
                            <option value="Received">Direct Spot Cash</option>
                            <option value="Pending">Add to Customer Udhaar Ledger</option>
                            <option value="Online">Online Payment</option>
                          </select>
                        </div>

                        {counterPaymentMethod === 'Received' && (
                          <div className="rounded-xl border-2 border-sky-300 bg-sky-50 p-4 space-y-3">
                            <div className="flex items-center justify-between gap-3">
                              <label className="text-xs font-black uppercase text-slate-700">Received Cash</label>
                              <input type="number" min="0" step="1" value={counterTenderedAmount} onChange={e => setCounterTenderedAmount(e.target.value)} placeholder="Enter amount" className="w-36 px-3 py-2.5 border-2 border-sky-400 rounded-lg bg-white text-right text-lg font-black focus:outline-none focus:ring-2 focus:ring-sky-400" required autoFocus />
                            </div>
                            <div className="grid grid-cols-2 gap-3 border-t border-sky-200 pt-3">
                              <div><span className="block text-[9px] font-black uppercase text-slate-500">Bill Total</span><strong className="text-base text-slate-900">Rs. {counterCartCalculations.total.toLocaleString()}</strong></div>
                              <div className="text-right"><span className="block text-[9px] font-black uppercase text-slate-500">Balance / Change Due</span><strong className={`text-xl font-black ${counterCashCalculation.shortAmount > 0 ? 'text-red-600' : 'text-emerald-700'}`}>Rs. {counterCashCalculation.changeDue.toLocaleString()}</strong></div>
                            </div>
                            {counterTenderedAmount !== '' && counterCashCalculation.shortAmount > 0 && <p className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-[10px] font-bold text-red-700">Received cash is short by Rs. {counterCashCalculation.shortAmount.toLocaleString()}. Enter full amount before finalizing.</p>}
                          </div>
                        )}

                        <button type="submit" disabled={counterCart.length === 0} className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold py-3 rounded-lg transition text-xs flex items-center justify-center gap-2 shadow-md">
                          <i className="fa-solid fa-check"></i> Finalize Sale & Print Receipt
                        </button>
                      </form>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: EMPTY JARS REGISTER */}
              {activeTab === 'gallon-ledger' && (
                <div className="space-y-6 animate-fadeIn font-semibold text-slate-700">
                  <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-100 pb-4 mb-6">
                      <div>
                        <h3 className="text-base font-bold text-slate-800">Empty Jars Manual Ledger</h3>
                        <p className="text-xs text-slate-400">Direct manual tracking of customer bottle claims.</p>
                      </div>
                      <button onClick={handleSaveAllGallons} className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-4 py-2 rounded-lg transition shadow-sm">
                        Save All Changes
                      </button>
                    </div>

                    {/* DYNAMIC TOP TOTAL GALLONS CARD */}
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-6 flex items-center justify-between shadow-sm animate-fadeIn">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-amber-100 text-amber-600 flex items-center justify-center">
                          <i className="fa-solid fa-rotate-left text-lg"></i>
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-400 font-bold uppercase tracking-wider">Total Outstanding Empty Jars (Top Counter)</span>
                          <strong className="text-xl font-extrabold text-amber-800 font-mono">
                            {totalEmptyJarsCalculated} Empty Jars
                          </strong>
                        </div>
                      </div>
                      <span className="text-[10px] bg-amber-100 text-amber-800 font-black px-2.5 py-1 rounded-full uppercase">
                        Real-time Total
                      </span>
                    </div>

                    <form onSubmit={handleEmptyJarMovement} className="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-6">
                      <div className="flex items-center justify-between gap-3 mb-3">
                        <div>
                          <h4 className="text-sm font-black text-slate-800">Record Empty Jar Movement</h4>
                          <p className="text-[10px] text-slate-500">Receive, return, damage or manually adjust a customer's jar balance.</p>
                        </div>
                        <span className="text-[9px] font-black text-sky-700 bg-sky-100 px-2 py-1 rounded-full">LIVE SYNC</span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
                        <select value={emptyJarAdjustCustomerId} onChange={e=>setEmptyJarAdjustCustomerId(e.target.value)} className="border rounded-lg px-3 py-2 text-xs font-bold bg-white" required>
                          <option value="">Select Customer</option>
                          {customers.slice().sort((a,b)=>String(a.name).localeCompare(String(b.name))).map(customer=><option key={customer.id} value={customer.id}>{customer.name} - {customer.phone} ({Number(customer.emptyGallons)||0})</option>)}
                        </select>
                        <select value={emptyJarAdjustType} onChange={e=>setEmptyJarAdjustType(e.target.value)} className="border rounded-lg px-3 py-2 text-xs font-bold bg-white">
                          <option>Receive Empty Jar</option>
                          <option>Return Empty Jar</option>
                          <option>Damage Adjustment</option>
                          <option>Manual Adjustment (+/-)</option>
                        </select>
                        <input type="number" step="1" value={emptyJarAdjustQty} onChange={e=>setEmptyJarAdjustQty(e.target.value)} placeholder={emptyJarAdjustType==='Manual Adjustment (+/-)'?'Signed Qty (+/-)':'Quantity'} className="border rounded-lg px-3 py-2 text-xs font-bold bg-white" required />
                        <input value={emptyJarAdjustNotes} onChange={e=>setEmptyJarAdjustNotes(e.target.value)} placeholder="Notes (optional)" className="border rounded-lg px-3 py-2 text-xs font-semibold bg-white" />
                        <button type="submit" className="bg-sky-600 hover:bg-sky-700 text-white rounded-lg px-4 py-2 text-xs font-black"><i className="fa-solid fa-floppy-disk mr-2"></i>Save Movement</button>
                      </div>
                      <p className="mt-2 text-[9px] text-slate-500 font-bold">Receive/Damage reduces outstanding jars. Return increases outstanding jars. Manual accepts + or - quantity.</p>
                    </form>

                    {/* Integrated Customer Search Bar */}
                    <div className="relative mb-6 max-w-md">
                      <i className="fa-solid fa-magnifying-glass text-slate-400 absolute left-3 top-3"></i>
                      <input 
                        type="text" 
                        placeholder="Search customer name or phone..." 
                        value={gallonSearchQuery}
                        onChange={e => setGallonSearchQuery(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 border border-slate-300 rounded-lg text-sm bg-slate-50 focus:bg-white focus:outline-none focus:border-sky-505 font-semibold shadow-sm"
                      />
                    </div>

                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-sm text-left text-slate-600 border-collapse">
                        <thead className="bg-slate-50 text-xs text-slate-700 uppercase font-semibold border-b">
                          <tr>
                            <th className="px-4 py-3">Customer Details</th>
                            <th className="px-4 py-3">Route Sector</th>
                            <th className="px-4 py-3 text-center">Outstanding Jars</th>
                            <th className="px-4 py-3 text-center">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {customers
                            .filter(cust => 
                              cust.name.toLowerCase().includes(gallonSearchQuery.toLowerCase()) ||
                              cust.phone.includes(gallonSearchQuery)
                            )
                            .map(cust => {
                              const currentVal = tempGallons[cust.id] !== undefined ? tempGallons[cust.id] : (cust.emptyGallons || 0);
                              return (
                                <tr key={cust.id} className="border-b hover:bg-slate-50 text-xs font-semibold">
                                  <td className="px-4 py-3 font-bold">
                                    <div className="text-slate-800">{cust.name}</div>
                                    <div className="text-[10px] text-slate-400 font-medium">{cust.phone}</div>
                                  </td>
                                  <td className="px-4 py-3">{cust.area}</td>
                                  <td className="px-4 py-3 text-center">
                                    <div className="flex items-center justify-center gap-1.5 font-semibold">
                                      {/* Minus Button */}
                                      <button 
                                        type="button"
                                        onClick={() => setTempGallons(prev => ({ ...prev, [cust.id]: Math.max(0, currentVal - 1) }))}
                                        className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs transition flex items-center justify-center border shadow-sm cursor-pointer"
                                      >
                                        -
                                      </button>
                                      
                                      {/* Interactive Input Value */}
                                      <input 
                                        type="number" 
                                        min="0"
                                        value={currentVal}
                                        onChange={e => setTempGallons(prev => ({ ...prev, [cust.id]: Math.max(0, Number(e.target.value)) }))}
                                        className="w-16 px-2 py-1.5 border border-slate-300 rounded text-center text-xs focus:outline-none focus:border-sky-505 bg-white font-black text-slate-800"
                                      />
                                      
                                      {/* Plus Button */}
                                      <button 
                                        type="button"
                                        onClick={() => setTempGallons(prev => ({ ...prev, [cust.id]: currentVal + 1 }))}
                                        className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs transition flex items-center justify-center border shadow-sm cursor-pointer"
                                      >
                                        +
                                      </button>
                                    </div>
                                  </td>
                                  <td className="px-4 py-3 text-center">
                                    <button onClick={() => handleSaveIndividualGallons(cust.id)} className="bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 font-bold px-3 py-1.5 rounded text-[10px] transition shadow-sm">
                                      Save Individual
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          {customers.filter(cust => 
                            cust.name.toLowerCase().includes(gallonSearchQuery.toLowerCase()) ||
                            cust.phone.includes(gallonSearchQuery)
                          ).length === 0 && (
                            <tr>
                              <td colSpan="4" className="text-center py-8 text-slate-400 italic text-xs">
                                No matching customers found.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="mt-6 border border-slate-200 rounded-xl overflow-hidden">
                      <div className="px-4 py-3 bg-slate-50 border-b flex items-center justify-between">
                        <div><h4 className="text-sm font-black text-slate-800">Empty Jar Movement History</h4><p className="text-[10px] text-slate-500">Latest adjustments with previous and current balance.</p></div>
                        <span className="text-[10px] font-black text-slate-500">{emptyJarMovements.length} entries</span>
                      </div>
                      <div className="overflow-x-auto max-h-80 overflow-y-auto">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-white sticky top-0 border-b"><tr><th className="px-3 py-2">Date / Time</th><th className="px-3 py-2">Customer</th><th className="px-3 py-2">Movement</th><th className="px-3 py-2 text-right">Change</th><th className="px-3 py-2 text-right">Balance</th><th className="px-3 py-2">Notes</th></tr></thead>
                          <tbody>
                            {emptyJarMovements.slice().sort((a,b)=>getTimeValue(b.updatedAt||b.createdAt)-getTimeValue(a.updatedAt||a.createdAt)).slice(0,250).map(row=><tr key={row.id} className="border-b hover:bg-slate-50"><td className="px-3 py-2 whitespace-nowrap">{row.date}<br/><span className="text-[9px] text-slate-400">{row.time}</span></td><td className="px-3 py-2 font-bold">{row.customerName}<br/><span className="text-[9px] font-medium text-slate-400">{row.phone}</span></td><td className="px-3 py-2">{row.type}</td><td className={`px-3 py-2 text-right font-black ${Number(row.delta)>=0?'text-amber-700':'text-emerald-700'}`}>{Number(row.delta)>=0?'+':''}{Number(row.delta)||0}</td><td className="px-3 py-2 text-right font-black">{Number(row.balanceAfter)||0}</td><td className="px-3 py-2 text-slate-500">{row.notes||'-'}</td></tr>)}
                            {emptyJarMovements.length===0&&<tr><td colSpan="6" className="text-center py-10 text-slate-400">No empty jar movement recorded yet.</td></tr>}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* DYNAMIC BOTTOM TOTAL GALLONS CARD */}
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mt-6 flex items-center justify-between shadow-sm animate-fadeIn">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-amber-100 text-amber-600 flex items-center justify-center">
                          <i className="fa-solid fa-rotate-left text-lg"></i>
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-400 font-bold uppercase tracking-wider">Total Outstanding Empty Jars (Bottom Counter)</span>
                          <strong className="text-xl font-extrabold text-amber-800 font-mono">
                            {totalEmptyJarsCalculated} Empty Jars
                          </strong>
                        </div>
                      </div>
                      <span className="text-[10px] bg-amber-100 text-amber-800 font-black px-2.5 py-1 rounded-full uppercase">
                        Real-time Total
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 5: LEDGER & WASOOLI */}
              {activeTab === 'ledger' && (
                <div className="space-y-6 animate-fadeIn font-semibold text-slate-700">
                  <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
                    <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm h-fit">
                      <h3 className="text-base font-bold text-sky-900 mb-4 flex items-center gap-2 border-b border-slate-100 pb-3">
                        <i className="fa-solid fa-dollar-sign"></i> Record Recovery Collection
                      </h3>
                      
                      <form onKeyDown={handleEnterMoveNext} onSubmit={handleReceiveRecovery} className="space-y-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1 font-semibold">Select Customer</label>
                          <select value={payCustId} onChange={e => setPayCustId(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-semibold" required>
                            <option value="">-- Choose Grahak --</option>
                            {customers.filter(c => Number(c.creditBalance) > 0).map(c => (
                              <option key={c.id} value={c.id}>{c.name} (Credit: Rs. {c.creditBalance})</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1 font-semibold">Amount Received</label>
                          <input type="number" min="1" value={payAmount} onChange={e => setPayAmount(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold bg-white" required />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Payment Received Through *</label>
                          <select value={payCollectionMode} onChange={e => { setPayCollectionMode(e.target.value); if (e.target.value !== 'Rider Cash') setPayRiderId(''); }} className="w-full px-3 py-2 border border-sky-200 rounded-lg text-sm bg-white font-bold" required>
                            <option value="Counter Cash">Counter Cash</option>
                            <option value="Rider Cash">Rider Cash</option>
                            <option value="Online">Online Payment</option>
                          </select>
                        </div>

                        {payCollectionMode === 'Rider Cash' && (
                          <div>
                            <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Collected By Rider *</label>
                            <select value={payRiderId} onChange={e => setPayRiderId(e.target.value)} className="w-full px-3 py-2 border border-sky-200 rounded-lg text-sm bg-white font-bold" required>
                              <option value="">-- Select Rider --</option>
                              {activeRiders.map(rider => <option key={rider.id} value={rider.id}>{rider.name}{rider.vehicle ? `  -  ${rider.vehicle}` : ''}</option>)}
                            </select>
                          </div>
                        )}

                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1 font-semibold">Remarks</label>
                          <input type="text" value={payNotes} onChange={e => setPayNotes(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                        </div>

                        <button type="submit" className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2.5 rounded-lg transition text-sm flex items-center justify-center gap-2">
                          <i className="fa-solid fa-check"></i> Deposit Recovery Cash
                        </button>
                      </form>
                    </div>

                    <div className="bg-white rounded-xl p-6 border border-amber-200 shadow-sm h-fit">
                      <h3 className="text-base font-bold text-amber-900 mb-4 flex items-center gap-2 border-b border-amber-100 pb-3">
                        <i className="fa-solid fa-store"></i> Wholesale Recovery
                      </h3>
                      <form onKeyDown={handleEnterMoveNext} onSubmit={handleReceiveWholesaleRecovery} className="space-y-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Select Shop / Cafe</label>
                          <select value={wholesalePayShopId} onChange={e => { setWholesalePayShopId(e.target.value); setWholesalePayInvoiceId(''); setWholesaleLedgerShopId(e.target.value); }} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-semibold" required>
                            <option value="">-- Choose Wholesale Account --</option>
                            {wholesaleOutstandingByShop.map(row => <option key={row.shop.id} value={row.shop.id}>{row.shop.businessName} (Due: Rs. {row.due.toLocaleString()})</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Invoice Allocation</label>
                          <select value={wholesalePayInvoiceId} onChange={e => setWholesalePayInvoiceId(e.target.value)} disabled={!selectedWholesaleDue} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-semibold">
                            <option value="">Auto adjust oldest invoices</option>
                            {selectedWholesaleDue?.openOrders.map(order => <option key={order.id} value={order.invoice || order.id}>{order.invoice || order.id} - Remaining Rs. {Number(order.remaining || 0).toLocaleString()}</option>)}
                          </select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Received Amount</label>
                            <input type="number" min="1" value={wholesalePayAmount} onChange={e => setWholesalePayAmount(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold bg-white" required />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Method</label>
                            <select value={wholesalePayMethod} onChange={e => setWholesalePayMethod(e.target.value)} className="w-full px-3 py-2 border border-amber-200 rounded-lg text-sm bg-white font-bold">
                              <option value="Counter Cash">Counter Cash</option>
                              <option value="Rider Cash">Rider Cash</option>
                              <option value="Online">Online Payment</option>
                            </select>
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Remarks</label>
                          <input type="text" value={wholesalePayNotes} onChange={e => setWholesalePayNotes(e.target.value)} placeholder="e.g. Cafe weekly payment" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                        </div>
                        <button type="submit" className="w-full bg-amber-600 hover:bg-amber-700 text-white font-bold py-2.5 rounded-lg transition text-sm flex items-center justify-center gap-2">
                          <i className="fa-solid fa-check-double"></i> Confirm Wholesale Payment
                        </button>
                      </form>
                    </div>

                    <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm lg:col-span-2">
                      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-100 pb-4 mb-4">
                        <div className="flex items-center gap-3">
                          <h3 className="text-base font-bold text-slate-800">Ledger Statement</h3>
                          {ledgerLookupId && (
                            <button onClick={handlePrintLedgerThermal} className="bg-sky-600 hover:bg-sky-700 text-white text-xs px-2.5 py-1 rounded flex items-center gap-1">
                              <i className="fa-solid fa-print"></i> Print Ledger (POS-80)
                            </button>
                          )}
                        </div>
                        <div className="flex flex-col gap-2 w-full sm:w-72">
                        <select value={ledgerLookupId} onChange={e => { setLedgerLookupId(e.target.value); if (e.target.value) setWholesaleLedgerShopId(''); }} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-slate-50 w-full font-bold">
                          <option value="">-- Lookup Customer Ledger --</option>
                          {customers.filter(c => Number(c.creditBalance) !== 0).map(c => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </select>
                        <select value={wholesaleLedgerShopId} onChange={e => { setWholesaleLedgerShopId(e.target.value); if (e.target.value) setLedgerLookupId(''); }} className="px-3 py-1.5 border border-amber-300 rounded-lg text-xs bg-amber-50 w-full font-bold">
                          <option value="">-- Lookup Wholesale Ledger --</option>
                          {wholesaleCustomers.map(shop => <option key={shop.id} value={shop.id}>{shop.businessName}</option>)}
                        </select>
                        </div>
                      </div>

                      {ledgerLookupId ? (
                        <div className="overflow-x-auto border rounded-lg">
                          <table className="w-full text-xs text-left border-collapse">
                            <thead className="bg-slate-50 text-slate-700 font-semibold border-b">
                              <tr>
                                <th className="px-4 py-3">Date</th>
                                <th className="px-4 py-3">Time</th>
                                <th className="px-4 py-3 font-semibold">Particulars</th>
                                <th className="px-4 py-3 font-semibold">Payment / Collector</th>
                                <th className="px-4 py-3 text-right font-semibold">Debit (+)</th>
                                <th className="px-4 py-3 text-right font-semibold">Credit (-)</th>
                                <th className="px-4 py-3 text-right font-semibold">Balance</th>
                              </tr>
                            </thead>
                            <tbody>
                              {customerStatementLogs.map((log, i) => (
                                <tr key={i} className="border-b font-medium">
                                  <td className="px-4 py-3">{log.date}</td>
                                  <td className="px-4 py-3 font-mono text-[10px]">{log.time || '--:--:--'}</td>
                                  <td className="px-4 py-3 font-bold">{log.detail}</td>
                                  <td className="px-4 py-3"><span className="bg-sky-50 text-sky-800 border border-sky-100 px-2 py-1 rounded-full text-[9px] font-black">{log.paymentMode || 'N/A'}</span></td>
                                  <td className="px-4 py-3 text-right text-rose-600 font-bold">{log.debit > 0 ? "Rs. " + log.debit : '-'}</td>
                                  <td className="px-4 py-3 text-right text-emerald-600 font-bold">{log.credit > 0 ? "Rs. " + log.credit : '-'}</td>
                                  <td className={`px-4 py-3 text-right font-black ${Number(log.balance || 0) > 0 ? 'text-rose-700' : Number(log.balance || 0) < 0 ? 'text-emerald-700' : 'text-slate-700'}`}>{formatLedgerBalance(log.balance || 0)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : wholesaleLedgerShopId ? (
                        renderWholesaleLedgerStatementTable(wholesaleShopStatementLogs, 'No wholesale ledger found for this shop.')
                      ) : (
                        <div className="text-center py-12 text-slate-400 text-xs italic">
                          Select customer or wholesale shop account to inspect audit records.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 6: CUSTOMER DIRECTORY */}
              {activeTab === 'customers' && (() => {
                const base = filteredCustomers;
                const list = base.filter(c => custView === 'all' || (custView === 'due' ? Number(c.creditBalance) > 0 : custView === 'jars' ? Number(c.emptyGallons) > 0 : Number(c.securityDeposit) > 0));
                const live = customers.filter(c => c && c.deleted !== true);
                const dueList = live.filter(c => Number(c.creditBalance) > 0);
                const stats = [
                  ['Kul Customers', live.length.toLocaleString(), `${live.filter(c => c.activeStatus).length} active`, 'fa-users', 'blue'],
                  ['Udhaar wale', dueList.length.toLocaleString(), `Rs ${dueList.reduce((sum, c) => sum + Number(c.creditBalance || 0), 0).toLocaleString()} baqi`, 'fa-file-invoice-dollar', 'amber'],
                  ['Khali bottles bahar', live.reduce((sum, c) => sum + Math.max(0, Number(c.emptyGallons) || 0), 0).toLocaleString(), `${live.filter(c => Number(c.emptyGallons) > 0).length} customers ke paas`, 'fa-recycle', 'cyan'],
                  ['Guarantee jama', `Rs ${live.reduce((sum, c) => sum + Math.max(0, Number(c.securityDeposit) || 0), 0).toLocaleString()}`, `${live.filter(c => Number(c.securityDeposit) > 0).length} customers`, 'fa-shield-heart', 'violet']
                ];
                const tints = ['bg-sky-100 text-sky-700','bg-emerald-100 text-emerald-700','bg-amber-100 text-amber-700','bg-violet-100 text-violet-700','bg-rose-100 text-rose-700','bg-cyan-100 text-cyan-700'];
                return (
                  <div className="zx-dash animate-fadeIn">
                    <div className="zx-kpis" style={{ marginTop:0 }}>
                      {stats.map(k => <div key={k[0]} className={`zx-kpi zx-tone-${k[4]}`}><div className="zx-kpi-top"><span className="zx-kpi-label">{k[0]}</span><span className="zx-kpi-icon"><i className={`fa-solid ${k[3]}`}></i></span></div><div className="zx-kpi-value">{k[1]}</div><div className="zx-kpi-sub">{k[2]}</div></div>)}
                    </div>

                    <div className="zx-card mt-4">
                      <div className="flex flex-col xl:flex-row gap-3 xl:items-center">
                        <div className="relative flex-1"><i className="fa-solid fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-sky-600"></i><input type="search" value={custSearch} onChange={e => setCustSearch(e.target.value)} placeholder="Naam, mobile number, ID, route ya address se dhoondein…" className="w-full pl-10 pr-3 py-2.5 border rounded-xl text-sm" /></div>
                        <select value={areaFilter} onChange={e => setAreaFilter(e.target.value)} className="border rounded-xl px-3 py-2.5 text-sm font-bold min-w-[170px]"><option value="All">Tamam Routes</option>{[...new Set(customers.map(c => c.area).filter(Boolean))].sort().map(area => <option key={area} value={area}>{area}</option>)}</select>
                        <div className="zx-seg">{[['all','Sab'],['due','Udhaar wale'],['jars','Bottles wale'],['guarantee','Guarantee']].map(([key,label]) => <button type="button" key={key} onClick={() => setCustView(key)} className={custView === key ? 'is-active' : ''}>{label}</button>)}</div>
                        <button type="button" onClick={() => setCustFormOpen(true)} className="bg-sky-600 text-white font-black px-5 py-2.5 rounded-xl text-sm whitespace-nowrap"><i className="fa-solid fa-user-plus mr-2"></i>Naya Customer</button>
                      </div>
                      <p className="text-[11px] text-slate-400 font-bold mt-2">{list.length} customer mile{(custSearch || areaFilter !== 'All' || custView !== 'all') && <button type="button" onClick={() => { setCustSearch(''); setAreaFilter('All'); setCustView('all'); }} className="ml-2 text-sky-700 underline">Filter hatayein</button>}</p>
                    </div>

                    {activeDispatches.some(o => o.status === 'Pending') && <div className="zx-card mt-4"><div className="zx-card-head"><div><h3 className="zx-card-title"><i className="fa-solid fa-truck-fast text-amber-500 mr-2"></i>Pending Dispatch Orders</h3><p className="zx-card-sub">Rider ke paas gaye orders — wapas aa kar settle karein</p></div></div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
                        {activeDispatches.filter(o => o.status === 'Pending').map(o => {
                          const customer = customers.find(c => c.id === o.customerId) || {};
                          const product = products.find(p => p.id === o.product);
                          return (
                            <div key={`card-${o.id}`} className="border border-slate-200 rounded-2xl p-4 bg-white shadow-sm hover:shadow-md transition">
                              <div className="flex items-start justify-between gap-3">
                                <div>
                                  <h4 className="font-black text-slate-800 text-sm">{o.customerName}</h4>
                                  <p className="text-[10px] text-slate-500">{customer.phone || manualPhone || 'No phone'} - {customer.address || o.time || 'Dispatch address'}</p>
                                  <p className="text-[10px] text-sky-700 font-black mt-1">{o.id} - {product?.name || o.product} x {o.qty}</p>
                                </div>
                                <span className={`px-2 py-1 rounded-full text-[9px] font-black ${o.status === 'Delivered' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{o.status}</span>
                              </div>
                              <div className="mt-3 grid grid-cols-1 gap-2">
                                <select value={o.riderId || ''} onChange={e => handleAssignRider(o.id, e.target.value)} disabled={o.status !== 'Pending'} className="w-full border border-sky-200 rounded-lg px-2 py-2 text-[10px] font-bold bg-white">
                                  <option value="">Unassigned Rider</option>
                                  {activeRiders.map(rider => <option key={rider.id} value={rider.id}>{rider.name}</option>)}
                                </select>
                                <div className="grid grid-cols-3 gap-1.5">
                                  <button onClick={() => startOrderSettlementWithType(o,'Received')} disabled={o.status !== 'Pending'} className="bg-emerald-600 disabled:bg-slate-200 text-white px-2 py-2 rounded-lg text-[10px] font-black">Spot Cash</button>
                                  <button onClick={() => startOrderSettlementWithType(o,'Online')} disabled={o.status !== 'Pending'} className="bg-sky-600 disabled:bg-slate-200 text-white px-2 py-2 rounded-lg text-[10px] font-black">Online</button>
                                  <button onClick={() => startOrderSettlementWithType(o,'Pending')} disabled={o.status !== 'Pending'} className="bg-rose-600 disabled:bg-slate-200 text-white px-2 py-2 rounded-lg text-[10px] font-black">Udhaar</button>
                                </div>
                                {currentUser.role === 'Admin' && <button onClick={() => startOrderSettlementWithType(o,'Cancelled')} disabled={o.status !== 'Pending'} className="text-[10px] text-slate-500 hover:text-red-600 font-black">Cancel Delivery Visit</button>}
                              </div>
                            </div>
                          );
                        })}
                        
                      </div>
                    </div>}

                    <div className="zx-cust-grid mt-4">
                      {list.map((c, index) => (
                        <div key={c.id} className={`zx-cust-card ${c.activeStatus === false ? 'is-inactive' : ''}`}>
                          <div className="flex items-start gap-3">
                            <span className={`zx-row-avatar ${tints[index % tints.length]}`} style={{ width:44, height:44, borderRadius:14 }}>{String(c.name || '?').slice(0, 2)}</span>
                            <div className="flex-1 min-w-0">
                              <button type="button" onClick={() => zxOpenKhata(c)} className="block text-left font-black text-slate-800 text-[15px] truncate w-full hover:underline">{c.name}</button>
                              <p className="text-[11px] text-slate-500 font-semibold truncate">{c.phone || 'Number nahi'} · {c.id}</p>
                              <p className="text-[11px] text-slate-400 font-semibold truncate"><i className="fa-solid fa-location-dot mr-1"></i>{c.address || '-'}</p>
                            </div>
                            <span className="zx-area-chip">{c.area || 'No route'}</span>
                          </div>
                          <div className="grid grid-cols-3 gap-2 mt-3">
                            <div className={`zx-mini ${Number(c.creditBalance) > 0 ? 'is-due' : ''}`}><small>Udhaar</small><b>Rs {Number(c.creditBalance || 0).toLocaleString()}</b></div>
                            <div className={`zx-mini ${Number(c.emptyGallons) > 0 ? 'is-jar' : ''}`}><small>Khali</small><b>{Number(c.emptyGallons) || 0}</b></div>
                            <div className={`zx-mini ${Number(c.securityDeposit) > 0 ? 'is-sec' : ''}`}><small>Guarantee</small><b>Rs {Number(c.securityDeposit || 0).toLocaleString()}</b></div>
                          </div>
                          <div className="zx-cust-actions">
                            <button type="button" onClick={() => zxOpenKhata(c)} className="is-primary"><i className="fa-solid fa-address-card"></i>Khata</button>
                            <button type="button" onClick={() => { setOrderCustId(c.id); setManualPhone(c.phone||''); setManualName(c.name||''); setManualAddress(c.address||''); openPermittedTab('dispatch'); }}><i className="fa-solid fa-truck-fast"></i>Order</button>
                            <button type="button" onClick={() => { setPayCustId(c.id); openPermittedTab('ledger'); }}><i className="fa-solid fa-hand-holding-dollar"></i>Payment</button>
                            {c.phone && <button type="button" title="WhatsApp" onClick={() => zxSendWhatsApp(c.phone, `Assalam o Alaikum ${c.name}, ${zxPlantName()} se.`)} className="is-icon text-emerald-600"><i className="fa-brands fa-whatsapp"></i></button>}
                            {c.phone && <a href={`tel:${c.phone}`} title="Call" className="is-icon"><i className="fa-solid fa-phone"></i></a>}
                            {hasPermission('edit-records') && <button type="button" title="Edit" onClick={() => startEditCustomer(c)} className="is-icon"><i className="fa-solid fa-pen"></i></button>}
                            {hasPermission('print') && <button type="button" title="Ledger print" onClick={() => handlePrintCustomerLedgerQuick(c)} className="is-icon"><i className="fa-solid fa-print"></i></button>}
                            {hasPermission('delete-records') && <button type="button" title="Delete" onClick={() => handlePermanentDeleteCustomer(c)} className="is-icon text-rose-500"><i className="fa-solid fa-trash"></i></button>}
                          </div>
                        </div>
                      ))}
                      {!list.length && <div className="zx-card col-span-full"><div className="zx-empty"><i className="fa-solid fa-user-slash"></i>Koi customer nahi mila{!customers.length && <><br /><button type="button" onClick={() => setCustFormOpen(true)} className="mt-3 bg-sky-600 text-white px-4 py-2 rounded-lg text-xs font-black">Pehla customer banayein</button></>}</div></div>}
                    </div>

                    {custFormOpen && <div className="fixed inset-0 z-[160] bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4" onMouseDown={e => { if (e.target === e.currentTarget) setCustFormOpen(false); }}>
                      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden animate-fadeIn">
                        <div className="zx-hero-main" style={{ borderRadius:0, padding:'18px 22px' }}><div className="relative z-10 flex items-center justify-between"><div><p className="zx-hero-greet">Customers</p><h3 className="text-xl font-black">Naya Customer Register</h3></div><button type="button" onClick={() => setCustFormOpen(false)} className="w-9 h-9 rounded-xl bg-white/15"><i className="fa-solid fa-xmark"></i></button></div></div>
                        <div className="p-6">
                      <form onKeyDown={handleEnterMoveNext} onSubmit={handleCreateCustomer} className="space-y-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1 font-semibold">Customer Name *</label>
                          <input type="text" value={newCustName} onChange={e => setNewCustName(e.target.value)} placeholder="e.g. Muhammad Kamran" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-sky-500 font-semibold" required />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1 font-semibold">Phone Number *</label>
                          <input type="text" value={newCustPhone} onChange={e => setNewCustPhone(e.target.value)} placeholder="e.g. 0300-1234567" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-sky-500 font-semibold" required />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1 font-semibold">Address / Location *</label>
                          <input type="text" value={newCustAddress} onChange={e => setNewCustAddress(e.target.value)} placeholder="e.g. House 4, Street 1, Gali 3" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-sky-500 font-semibold" required />
                        </div>
                        <div className="relative">
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1 font-semibold">Delivery Route Area *</label>
                          <input type="text" value={newCustArea} onChange={e => handleAreaChange(e.target.value)} placeholder="Type route (e.g. Gulberg, Saddar)" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-sky-500 font-semibold" required />
                        </div>
                        <button type="submit" className="w-full bg-sky-600 hover:bg-sky-700 text-white font-bold py-2.5 rounded-lg transition text-sm flex items-center justify-center gap-2">
                          <i className="fa-solid fa-plus text-xs"></i> Save Customer
                        </button>
                      </form>
                          <p className="text-[11px] text-slate-400 mt-3">Guarantee / security raqam save hone ke baad customer ke Khata mein daalein.</p>
                        </div>
                      </div>
                    </div>}
                  </div>
                );
              })()}

              {/* INVENTORY & STOCK CONTROL */}
              {activeTab === 'inventory' && (
                <div className="space-y-5 animate-fadeIn font-semibold text-slate-700">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    {products.map(p => { const pack=inventorySummary[p.id]||{}; const single=inventorySummary[`${p.id}:Single`]||{}; return <div key={p.id} className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm"><p className="text-[10px] uppercase text-slate-400 font-black">{p.name}</p><div className="grid grid-cols-2 gap-2 mt-2"><div><p className={`text-xl font-black ${pack.balance<=0?'text-rose-600':'text-sky-700'}`}>{pack.balance||0}</p><p className="text-[9px] text-slate-400">Packs</p></div><div><p className={`text-xl font-black ${single.balance<=0?'text-rose-600':'text-emerald-700'}`}>{single.balance||0}</p><p className="text-[9px] text-slate-400">Single Bottles</p></div></div></div> })}
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                    <form onKeyDown={handleEnterMoveNext} onSubmit={handleInventoryMovement} className="bg-white border rounded-xl p-5 shadow-sm space-y-3">
                      <h3 className="font-black border-b pb-3"><i className="fa-solid fa-boxes-stacked text-sky-600 mr-2"></i>Stock Entry</h3>
                      <div className="grid grid-cols-2 gap-2"><button type="button" onClick={()=>setInventoryAction('Stock In')} className={`py-2 rounded-lg text-xs font-black ${inventoryAction==='Stock In'?'bg-sky-600 text-white':'bg-slate-100'}`}>Add Stock</button><button type="button" onClick={()=>setInventoryAction('Manual Stock Out')} className={`py-2 rounded-lg text-xs font-black ${inventoryAction==='Manual Stock Out'?'bg-rose-600 text-white':'bg-slate-100'}`}>Manual Stock Out</button></div>
                      <select value={inventoryProductId} onChange={e=>setInventoryProductId(e.target.value)} className="w-full border rounded-lg px-3 py-2 text-xs bg-white">{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
                      <div><label className="block text-[9px] font-black uppercase text-slate-500 mb-1">Stock Type</label><select value={inventoryUnit} onChange={e=>setInventoryUnit(e.target.value)} className="w-full border rounded-lg px-3 py-2 text-xs bg-white font-bold"><option value="Pack">Pack</option><option value="Single">Single Bottle</option></select></div>
                      <input type="number" min="1" value={inventoryQty} onChange={e=>setInventoryQty(e.target.value)} placeholder="Quantity" className="w-full border rounded-lg px-3 py-2 text-xs" required />
                      {inventoryAction==='Manual Stock Out'&&<select value={inventoryReason} onChange={e=>setInventoryReason(e.target.value)} className="w-full border rounded-lg px-3 py-2 text-xs bg-white">{['Damage','Expired','Office Use','Free Sample','Stock Adjustment','Other'].map(x=><option key={x}>{x}</option>)}</select>}
                      <input value={inventoryNote} onChange={e=>setInventoryNote(e.target.value)} placeholder="Note (optional)" className="w-full border rounded-lg px-3 py-2 text-xs" />
                      <button className="w-full bg-slate-900 text-white rounded-lg py-2.5 text-xs font-black">Save Stock Entry</button>
                    </form>
                    <div className="lg:col-span-2 bg-white border rounded-xl p-5 shadow-sm overflow-x-auto">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-4"><h3 className="font-black">Live Inventory Balance</h3><div className="flex gap-2"><button onClick={()=>exportCSV('Neer-Inventory.csv',products.flatMap(p=>['Pack','Single'].map(unit=>{const s=inventorySummary[inventoryKey(p.id,unit)]||{};return {Product:p.name,Unit:unit,Opening:s.opening||0,StockIn:s.stockIn||0,AutoOut:s.autoOut||0,ManualOut:s.manualOut||0,Balance:s.balance||0}})))} className="bg-emerald-600 text-white px-3 py-2 rounded-lg text-[10px] font-black">Export Excel</button><button onClick={()=>printBusinessReport('Inventory Report',['Product','Unit','Opening','Stock In','Auto Out','Manual Out','Balance'],products.flatMap(p=>['Pack','Single'].map(unit=>{const s=inventorySummary[inventoryKey(p.id,unit)]||{};return [p.name,unit,s.opening||0,s.stockIn||0,s.autoOut||0,s.manualOut||0,s.balance||0]})))} className="bg-sky-600 text-white px-3 py-2 rounded-lg text-[10px] font-black">Print / PDF</button></div></div>
                      <p className="text-[10px] text-slate-500 mb-3">Opening Stock ka matlab: aaj system start karte waqt mojood stock. Stock In se naya stock add hota hai, Auto Out sales se khud cut hota hai, Manual Out damage/adjustment ke liye hai.</p>
                      <table className="w-full text-xs"><thead className="bg-slate-50"><tr>{['Product','Unit','Opening Setup','Stock In','Auto Sale Out','Manual Adjustment Out','Current Balance','Admin Opening Setup'].map(h=><th key={h} className="p-3 text-left">{h}</th>)}</tr></thead><tbody>{products.flatMap(p=>['Pack','Single'].map(unit=>{const key=inventoryKey(p.id,unit);const s=inventorySummary[key]||{};return <tr key={key} className="border-t"><td className="p-3 font-black">{p.name}</td><td className="p-3"><span className="bg-slate-100 px-2 py-1 rounded-full font-black">{unit}</span></td><td className="p-3">{s.opening||0}</td><td className="p-3 text-emerald-700 font-bold">{s.stockIn||0}</td><td className="p-3 text-rose-600">{s.autoOut||0}</td><td className="p-3 text-rose-600">{s.manualOut||0}</td><td className={`p-3 font-black ${(s.balance||0)<=0?'text-rose-700':'text-sky-700'}`}>{s.balance||0}</td><td className="p-3"><input type="number" min="0" value={inventoryOpening[key]||0} disabled={currentUser.role!=='Admin'} onChange={e=>setInventoryOpening(prev=>({...prev,[key]:Number(e.target.value)||0}))} className="w-24 border rounded px-2 py-1 font-bold" /></td></tr>}))}</tbody></table>
                    </div>
                  </div>
                  <div className="bg-white border rounded-xl p-5 shadow-sm">
                    <div className="flex flex-wrap items-end justify-between gap-3 mb-3"><div><h3 className="font-black">Full Stock Ledger</h3><p className="text-[10px] text-slate-400">Movement-wise running stock audit</p></div><div className="flex flex-wrap gap-2"><button onClick={()=>exportCSV('Zahi-Stock-Ledger.csv',filteredInventoryLedgerEntries)} className="bg-emerald-600 text-white px-3 py-2 rounded-lg text-[10px] font-black">Export Excel</button><button onClick={()=>printBusinessReport('Stock Ledger',['Date','Time','Product','Unit','Opening','Stock In','Auto Sale Out','Manual Out','Damage / Waste','Return In','Balance','Reference','User','Remarks'],filteredInventoryLedgerEntries.map(m=>[m.date,m.time,products.find(p=>p.id===m.productId)?.name||m.productId,m.unit||'Pack',m.opening,m.stockIn,m.autoOut,m.manualOut,m.damageWaste,m.returnIn,m.balance,m.reference||'',m.user||'',m.note||m.reason||'']))} className="bg-sky-600 text-white px-3 py-2 rounded-lg text-[10px] font-black">Print / PDF</button></div></div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 mb-3"><select value={inventoryLedgerProduct} onChange={e=>setInventoryLedgerProduct(e.target.value)} className="border rounded-lg px-3 py-2 text-xs bg-white"><option value="All">All Products</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><select value={inventoryLedgerType} onChange={e=>setInventoryLedgerType(e.target.value)} className="border rounded-lg px-3 py-2 text-xs bg-white"><option value="All">All Movement Types</option>{[...new Set(inventoryLedgerEntries.map(m=>m.type).filter(Boolean))].map(type=><option key={type}>{type}</option>)}</select><input type="date" value={inventoryLedgerFrom} onChange={e=>setInventoryLedgerFrom(e.target.value)} className="border rounded-lg px-3 py-2 text-xs" title="From date"/><input type="date" value={inventoryLedgerTo} onChange={e=>setInventoryLedgerTo(e.target.value)} className="border rounded-lg px-3 py-2 text-xs" title="To date"/></div>
                    <div className="overflow-x-auto max-h-[430px] border rounded-xl"><table className="w-full min-w-[1680px] text-xs table-fixed"><colgroup><col className="w-[100px]"/><col className="w-[90px]"/><col className="w-[190px]"/><col className="w-[90px]"/>{Array.from({length:7}).map((_,i)=><col key={i} className="w-[105px]"/>)}<col className="w-[170px]"/><col className="w-[120px]"/><col className="w-[220px]"/></colgroup><thead className="bg-slate-50 sticky top-0 z-10"><tr>{['Date','Time','Product','Unit Type','Opening','Stock In','Auto Sale Out','Manual Adjustment Out','Damage / Waste','Return In','Current Balance','Reference / Invoice No','User','Remarks'].map((h,index)=><th key={h} className={`p-3 whitespace-nowrap ${index>=4&&index<=10?'text-right':'text-left'}`}>{h}</th>)}</tr></thead><tbody>{filteredInventoryLedgerEntries.slice().reverse().map(m=><tr key={m.id} className="border-t align-top"><td className="p-3 whitespace-nowrap">{m.date}</td><td className="p-3 whitespace-nowrap text-[10px]">{m.time||'--:--'}</td><td className="p-3 font-black whitespace-normal break-words">{products.find(p=>p.id===m.productId)?.name||m.productId}</td><td className="p-3 font-black whitespace-nowrap">{m.unit||'Pack'}</td>{[m.opening,m.stockIn,m.autoOut,m.manualOut,m.damageWaste,m.returnIn].map((value,index)=><td key={index} className="p-3 text-right tabular-nums">{Number(value||0).toLocaleString()}</td>)}<td className={`p-3 text-right font-black tabular-nums ${Number(m.balance)<0?'bg-rose-50 text-rose-700':'text-sky-700'}`}>{Number(m.balance||0).toLocaleString()}</td><td className="p-3 whitespace-normal break-words">{m.reference||'-'}</td><td className="p-3 whitespace-normal break-words">{m.user||'-'}</td><td className="p-3 whitespace-normal break-words">{m.note||m.reason||'-'}</td></tr>)}{filteredInventoryLedgerEntries.length===0&&<tr><td colSpan="14" className="p-10 text-center text-slate-400">No stock movement matches these filters.</td></tr>}</tbody></table></div>
                  </div>
                </div>
              )}

              {/* STORE / RAW MATERIAL INVENTORY */}
              {activeTab === 'store' && (
                <div className="space-y-4 animate-fadeIn font-semibold text-slate-700">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="bg-white border rounded-xl p-4"><p className="text-[9px] uppercase text-slate-400 font-black">Active Store Items</p><p className="text-2xl font-black text-sky-700">{storeItems.filter(item=>item.active!==false).length}</p></div>
                    <div className="bg-white border rounded-xl p-4"><p className="text-[9px] uppercase text-slate-400 font-black">Low Stock Alerts</p><p className="text-2xl font-black text-red-700">{storeLowStockItems.length}</p></div>
                    <div className="bg-white border rounded-xl p-4"><p className="text-[9px] uppercase text-slate-400 font-black">Issued to Production</p><p className="text-2xl font-black text-amber-700">{Object.values(storeInventorySummary).reduce((sum,row)=>sum+row.issued,0).toLocaleString()}</p></div>
                    <div className="bg-white border rounded-xl p-4"><p className="text-[9px] uppercase text-slate-400 font-black">Damage / Wastage</p><p className="text-2xl font-black text-rose-700">{Object.values(storeInventorySummary).reduce((sum,row)=>sum+row.damage,0).toLocaleString()}</p></div>
                  </div>
                  <div className="flex flex-wrap gap-2 bg-white border rounded-xl p-3">{[['items','Item Register'],['movement','Stock Movement'],['report','Store Stock Report']].map(tab=><button type="button" key={tab[0]} onClick={()=>setStoreSubTab(tab[0])} className={`px-4 py-2 rounded-lg text-xs font-black ${storeSubTab===tab[0]?'bg-sky-600 text-white':'bg-slate-100 text-slate-600'}`}>{tab[1]}</button>)}</div>

                  {storeSubTab === 'items' && <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                    <form onSubmit={handleSaveStoreItem} className="bg-white border rounded-xl p-5 shadow-sm space-y-3">
                      <h3 className="font-black border-b pb-3">{storeItemEditingId ? 'Edit Store Item' : 'Add Store Item'}</h3>
                      <input value={storeItemForm.name} onChange={e=>setStoreItemForm({...storeItemForm,name:e.target.value})} placeholder="Item name *" className="w-full border rounded-lg px-3 py-2 text-xs" required />
                      <div className="grid grid-cols-2 gap-2">
                        <select value={storeItemForm.category} onChange={e=>setStoreItemForm({...storeItemForm,category:e.target.value})} className="border rounded-lg px-3 py-2 text-xs bg-white">{(categorySettings?.storeCategories || DEFAULT_CATEGORY_SETTINGS.storeCategories).map(value=><option key={value}>{value}</option>)}</select>
                        <select value={storeItemForm.unit} onChange={e=>setStoreItemForm({...storeItemForm,unit:e.target.value})} className="border rounded-lg px-3 py-2 text-xs bg-white">{['Piece','Kg','Liter','Roll','Carton','Pack','Bag'].map(value=><option key={value}>{value}</option>)}</select>
                      </div>
                      <div className="grid grid-cols-2 gap-2"><input type="number" step="0.01" min="0" value={storeItemForm.openingStock} onChange={e=>setStoreItemForm({...storeItemForm,openingStock:e.target.value})} placeholder="Opening stock" className="border rounded-lg px-3 py-2 text-xs"/><input type="number" step="0.01" min="0" value={storeItemForm.purchasePrice} onChange={e=>setStoreItemForm({...storeItemForm,purchasePrice:e.target.value})} placeholder="Purchase price" className="border rounded-lg px-3 py-2 text-xs"/></div>
                      <div className="grid grid-cols-2 gap-2"><select value={storeItemForm.supplierId} onChange={e=>setStoreItemForm({...storeItemForm,supplierId:e.target.value})} className="border rounded-lg px-3 py-2 text-xs bg-white"><option value="">Supplier optional</option>{suppliers.map(supplier=><option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select><input type="number" min="0" value={storeItemForm.lowStockLevel} onChange={e=>setStoreItemForm({...storeItemForm,lowStockLevel:e.target.value})} placeholder="Low stock level" className="border rounded-lg px-3 py-2 text-xs"/></div>
                      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={storeItemForm.active} onChange={e=>setStoreItemForm({...storeItemForm,active:e.target.checked})}/> Active item</label>
                      <div className="flex gap-2"><button className="flex-1 bg-sky-600 text-white py-2.5 rounded-lg text-xs font-black">Save Store Item</button>{storeItemEditingId&&<button type="button" onClick={resetStoreItemForm} className="px-4 bg-slate-200 rounded-lg text-xs font-bold">Cancel</button>}</div>
                    </form>
                    <div className="xl:col-span-2 bg-white border rounded-xl p-5 shadow-sm">
                      <div className="flex gap-2 mb-3"><input value={storeSearch} onChange={e=>setStoreSearch(e.target.value)} placeholder="Search item, category or unit..." className="flex-1 border rounded-lg px-3 py-2 text-xs"/><button type="button" onClick={()=>exportCSV('Neer-Store-Stock.csv',storeItems.map(item=>({Item:item.name,Category:item.category,Unit:item.unit,CurrentStock:storeInventorySummary[item.id]?.balance||0,LowStockLevel:item.lowStockLevel||0,Status:item.active===false?'Inactive':'Active'})))} className="bg-emerald-600 text-white px-3 rounded-lg text-[10px] font-black">Export</button></div>
                      <div className="overflow-x-auto max-h-[520px] border rounded-lg"><table className={`w-full text-xs ${compactTables?'neer-compact-table':''}`}><thead className="bg-slate-50"><tr>{['Item','Category / Unit','Current Stock','Purchase Price','Alert','Quick Actions'].map(label=><th key={label} className="p-3 text-left">{label}</th>)}</tr></thead><tbody>
                        {storeItems.filter(item=>!storeSearch||[item.name,item.category,item.unit].some(value=>String(value||'').toLowerCase().includes(storeSearch.toLowerCase()))).sort((a,b)=>String(a.name).localeCompare(String(b.name))).map(item=>{const balance=Number(storeInventorySummary[item.id]?.balance)||0;const low=balance<=Number(item.lowStockLevel||0);return <tr key={item.id} className="border-t"><td className="p-3 font-black">{item.name}<span className="block text-[9px] text-slate-400">{item.active===false?'Inactive':'Active'} · {item.id}</span></td><td className="p-3">{item.category}<span className="block text-slate-400">{item.unit}</span></td><td className={`p-3 font-black ${low?'text-red-700':'text-sky-700'}`}>{balance.toLocaleString()} {item.unit}</td><td className="p-3">Rs. {Number(item.purchasePrice||0).toLocaleString()}</td><td className="p-3">{low?<span className="bg-red-100 text-red-700 px-2 py-1 rounded-full text-[9px] font-black">LOW STOCK</span>:<span className="text-emerald-700 text-[9px] font-black">OK</span>}</td><td className="p-3"><div className="flex flex-wrap gap-1"><button onClick={()=>startStoreMovement(item,'Stock In / Purchase')} className="bg-emerald-50 text-emerald-700 border px-2 py-1 rounded font-black">Stock In</button><button onClick={()=>startStoreMovement(item,'Issue to Production')} className="bg-amber-50 text-amber-700 border px-2 py-1 rounded font-black">Issue</button><button onClick={()=>startStoreMovement(item,'Damage / Wastage')} className="bg-rose-50 text-rose-700 border px-2 py-1 rounded font-black">Damage</button><button onClick={()=>startEditStoreItem(item)} className="bg-sky-50 text-sky-700 border px-2 py-1 rounded font-black">Edit</button></div></td></tr>})}
                        {storeItems.length===0&&<tr><td colSpan="6" className="py-12 text-center text-slate-400">No record found. Add the first raw material item.</td></tr>}
                      </tbody></table></div>
                    </div>
                  </div>}

                  {storeSubTab === 'movement' && <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    <form onSubmit={handleStoreMovement} className="bg-white border rounded-xl p-5 shadow-sm space-y-3">
                      <h3 className="font-black border-b pb-3">Store Stock Movement</h3>
                      <select value={storeMovementForm.itemId} onChange={e=>{const item=storeItems.find(row=>row.id===e.target.value);setStoreMovementForm({...storeMovementForm,itemId:e.target.value,unitPrice:Number(item?.purchasePrice)||0})}} className="w-full border rounded-lg px-3 py-2 text-xs bg-white" required><option value="">-- Select Store Item --</option>{storeItems.filter(item=>item.active!==false).map(item=><option key={item.id} value={item.id}>{item.name} ({storeInventorySummary[item.id]?.balance||0} {item.unit})</option>)}</select>
                      <select value={storeMovementForm.type} onChange={e=>setStoreMovementForm({...storeMovementForm,type:e.target.value})} className="w-full border rounded-lg px-3 py-2 text-xs bg-white">{['Stock In / Purchase','Issue to Production','Damage / Wastage','Return','Manual Adjustment'].map(value=><option key={value}>{value}</option>)}</select>
                      <div className="grid grid-cols-2 gap-2"><input type="number" min={storeMovementForm.type==='Manual Adjustment'?undefined:'0.01'} step="0.01" value={storeMovementForm.qty} onChange={e=>setStoreMovementForm({...storeMovementForm,qty:e.target.value})} placeholder={storeMovementForm.type==='Manual Adjustment'?'Use + or - quantity':'Quantity'} className="border rounded-lg px-3 py-2 text-xs"/><input type="number" min="0" step="0.01" value={storeMovementForm.unitPrice} onChange={e=>setStoreMovementForm({...storeMovementForm,unitPrice:e.target.value})} placeholder="Unit price" className="border rounded-lg px-3 py-2 text-xs"/></div>
                      <input value={storeMovementForm.notes} onChange={e=>setStoreMovementForm({...storeMovementForm,notes:e.target.value})} placeholder="Notes / reference" className="w-full border rounded-lg px-3 py-2 text-xs"/>
                      <button className="w-full bg-slate-900 text-white py-2.5 rounded-lg text-xs font-black">Record Movement</button>
                    </form>
                    <div className="lg:col-span-2 bg-white border rounded-xl p-5 shadow-sm overflow-x-auto"><h3 className="font-black mb-3">Recent Store Activity</h3><table className={`w-full text-xs ${compactTables?'neer-compact-table':''}`}><thead className="bg-slate-50"><tr>{['Date / Time','Item','Movement','Qty','Price','User / Notes'].map(label=><th key={label} className="p-3 text-left">{label}</th>)}</tr></thead><tbody>{storeMovements.slice().sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||''))).slice(0,150).map(row=><tr key={row.id} className="border-t"><td className="p-3">{row.date}<span className="block text-[9px] text-slate-400">{row.time}</span></td><td className="p-3 font-black">{row.itemName||storeItems.find(item=>item.id===row.itemId)?.name}</td><td className="p-3">{row.type}</td><td className="p-3 font-black">{row.qty}</td><td className="p-3">Rs. {Number(row.unitPrice||0).toLocaleString()}</td><td className="p-3">{row.user}<span className="block text-[9px] text-slate-400">{row.notes}</span></td></tr>)}{storeMovements.length===0&&<tr><td colSpan="6" className="py-12 text-center text-slate-400">No record found</td></tr>}</tbody></table></div>
                  </div>}

                  {storeSubTab === 'report' && <div className="bg-white border rounded-xl p-5 shadow-sm overflow-x-auto"><div className="flex justify-between gap-2 mb-3"><div><h3 className="font-black">Store Stock Report</h3><p className="text-[10px] text-slate-400">Finished product stock remains separate from this raw-material report.</p></div><button onClick={()=>printBusinessReport('Store Stock Report',['Item','Unit','Opening','Stock In','Issued','Damage','Return','Adjustment','Current'],storeItems.map(item=>{const row=storeInventorySummary[item.id]||{};return [item.name,item.unit,row.opening||0,row.stockIn||0,row.issued||0,row.damage||0,row.returnQty||0,row.adjustment||0,row.balance||0]}))} className="bg-sky-600 text-white px-4 rounded-lg text-[10px] font-black">Print / PDF</button></div><table className={`w-full text-xs ${compactTables?'neer-compact-table':''}`}><thead className="bg-slate-50"><tr>{['Item','Unit','Opening','Stock In','Issued','Damage / Wastage','Return','Adjustment','Current Stock'].map(label=><th key={label} className="p-3 text-left">{label}</th>)}</tr></thead><tbody>{storeItems.map(item=>{const row=storeInventorySummary[item.id]||{};return <tr key={item.id} className="border-t"><td className="p-3 font-black">{item.name}</td><td className="p-3">{item.unit}</td><td className="p-3">{row.opening||0}</td><td className="p-3 text-emerald-700">{row.stockIn||0}</td><td className="p-3 text-amber-700">{row.issued||0}</td><td className="p-3 text-rose-700">{row.damage||0}</td><td className="p-3">{row.returnQty||0}</td><td className="p-3">{row.adjustment||0}</td><td className="p-3 font-black text-sky-700">{row.balance||0}</td></tr>})}</tbody></table></div>}
                </div>
              )}

              {/* SUPPLIER & PURCHASE MODULE */}
              {activeTab === 'suppliers' && (
                <div className="space-y-4 animate-fadeIn font-semibold text-slate-700">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3"><div className="bg-white border rounded-xl p-4"><p className="text-[9px] uppercase text-slate-400 font-black">Active Suppliers</p><p className="text-2xl font-black text-sky-700">{suppliers.filter(row=>row.active!==false).length}</p></div><div className="bg-white border rounded-xl p-4"><p className="text-[9px] uppercase text-slate-400 font-black">Total Purchase</p><p className="text-xl font-black text-slate-800">Rs. {purchases.reduce((sum,row)=>sum+Number(row.netAmount||0),0).toLocaleString()}</p></div><div className="bg-white border rounded-xl p-4"><p className="text-[9px] uppercase text-slate-400 font-black">Paid</p><p className="text-xl font-black text-emerald-700">Rs. {supplierLedgerSummary.reduce((sum,row)=>sum+row.paid,0).toLocaleString()}</p></div><div className="bg-white border rounded-xl p-4"><p className="text-[9px] uppercase text-slate-400 font-black">Balance Payable</p><p className="text-xl font-black text-rose-700">Rs. {supplierLedgerSummary.reduce((sum,row)=>sum+row.balance,0).toLocaleString()}</p></div></div>
                  <div className="flex flex-wrap gap-2 bg-white border rounded-xl p-3">{[['register','Supplier Register'],['purchase','Purchase Entry'],['ledger','Supplier Ledger / Payment'],['report','Purchase Report']].map(tab=><button type="button" key={tab[0]} onClick={()=>setSupplierSubTab(tab[0])} className={`px-4 py-2 rounded-lg text-xs font-black ${supplierSubTab===tab[0]?'bg-sky-600 text-white':'bg-slate-100 text-slate-600'}`}>{tab[1]}</button>)}</div>
                  {supplierSubTab==='register'&&<div className="grid grid-cols-1 xl:grid-cols-3 gap-4"><form onSubmit={handleSaveSupplier} className="bg-white border rounded-xl p-5 shadow-sm space-y-2"><h3 className="font-black border-b pb-3">{supplierEditingId?'Edit Supplier':'Add Supplier'}</h3>{[['name','Supplier name *'],['contactPerson','Contact person'],['mobile','Mobile'],['address','Address'],['notes','Notes']].map(field=><input key={field[0]} value={supplierForm[field[0]]} onChange={e=>setSupplierForm({...supplierForm,[field[0]]:e.target.value})} placeholder={field[1]} required={field[0]==='name'} className="w-full border rounded-lg px-3 py-2 text-xs"/>)}<input type="number" step="0.01" value={supplierForm.openingBalance} onChange={e=>setSupplierForm({...supplierForm,openingBalance:e.target.value})} placeholder="Opening balance" className="w-full border rounded-lg px-3 py-2 text-xs"/><label className="flex gap-2 items-center text-xs"><input type="checkbox" checked={supplierForm.active} onChange={e=>setSupplierForm({...supplierForm,active:e.target.checked})}/> Active supplier</label><div className="flex gap-2"><button className="flex-1 bg-sky-600 text-white py-2.5 rounded-lg text-xs font-black">Save Supplier</button>{supplierEditingId&&<button type="button" onClick={resetSupplierForm} className="px-4 bg-slate-200 rounded-lg text-xs font-bold">Cancel</button>}</div></form><div className="xl:col-span-2 bg-white border rounded-xl p-5 shadow-sm"><input value={supplierSearch} onChange={e=>setSupplierSearch(e.target.value)} placeholder="Search supplier, mobile or contact person..." className="w-full border rounded-lg px-3 py-2 text-xs mb-3"/><div className="overflow-x-auto"><table className={`w-full text-xs ${compactTables?'neer-compact-table':''}`}><thead className="bg-slate-50"><tr>{['Supplier','Contact','Opening','Payable','Status','Quick Actions'].map(label=><th key={label} className="p-3 text-left">{label}</th>)}</tr></thead><tbody>{supplierLedgerSummary.filter(row=>!supplierSearch||[row.supplier.name,row.supplier.mobile,row.supplier.contactPerson].some(value=>String(value||'').toLowerCase().includes(supplierSearch.toLowerCase()))).sort((a,b)=>String(a.supplier.name).localeCompare(String(b.supplier.name))).map(row=><tr key={row.supplier.id} className="border-t"><td className="p-3 font-black">{row.supplier.name}<span className="block text-[9px] text-slate-400">{row.supplier.contactPerson}</span></td><td className="p-3">{row.supplier.mobile}<span className="block text-[9px] text-slate-400">{row.supplier.address}</span></td><td className="p-3">Rs. {Number(row.supplier.openingBalance||0).toLocaleString()}</td><td className="p-3 font-black text-rose-700">Rs. {row.balance.toLocaleString()}</td><td className="p-3">{row.supplier.active===false?'Inactive':'Active'}</td><td className="p-3"><div className="flex flex-wrap gap-1"><button onClick={()=>startSupplierPurchase(row.supplier)} className="bg-emerald-50 text-emerald-700 border px-2 py-1 rounded font-black">New Purchase</button><button onClick={()=>{setSupplierPaymentForm({...supplierPaymentForm,supplierId:row.supplier.id});setSupplierSubTab('ledger')}} className="bg-amber-50 text-amber-700 border px-2 py-1 rounded font-black">Payment</button><button onClick={()=>{setSupplierPaymentForm({...supplierPaymentForm,supplierId:row.supplier.id});setSupplierSubTab('ledger')}} className="bg-sky-50 text-sky-700 border px-2 py-1 rounded font-black">Ledger</button><button onClick={()=>startEditSupplier(row.supplier)} className="bg-slate-100 text-slate-700 border px-2 py-1 rounded font-black">Edit</button></div></td></tr>)}{suppliers.length===0&&<tr><td colSpan="6" className="py-12 text-center text-slate-400">No record found</td></tr>}</tbody></table></div></div></div>}
                  {supplierSubTab==='purchase'&&<div className="grid grid-cols-1 lg:grid-cols-3 gap-4"><form onSubmit={handleSavePurchase} className="bg-white border rounded-xl p-5 shadow-sm space-y-3"><h3 className="font-black border-b pb-3">Purchase Entry</h3><div className="grid grid-cols-2 gap-2"><input type="date" value={purchaseForm.date} onChange={e=>setPurchaseForm({...purchaseForm,date:e.target.value})} className="border rounded-lg px-3 py-2 text-xs"/><input value={purchaseForm.invoiceNo} onChange={e=>setPurchaseForm({...purchaseForm,invoiceNo:e.target.value})} placeholder="Invoice number" className="border rounded-lg px-3 py-2 text-xs"/></div><select value={purchaseForm.supplierId} onChange={e=>setPurchaseForm({...purchaseForm,supplierId:e.target.value})} className="w-full border rounded-lg px-3 py-2 text-xs bg-white" required><option value="">-- Select Supplier --</option>{suppliers.filter(row=>row.active!==false).map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select><select value={purchaseForm.itemId} onChange={e=>{const item=storeItems.find(row=>row.id===e.target.value);setPurchaseForm({...purchaseForm,itemId:e.target.value,price:Number(item?.purchasePrice)||0})}} className="w-full border rounded-lg px-3 py-2 text-xs bg-white" required><option value="">-- Select Store Item --</option>{storeItems.filter(row=>row.active!==false).map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select><div className="grid grid-cols-2 gap-2"><input type="number" min="0.01" step="0.01" value={purchaseForm.qty} onChange={e=>setPurchaseForm({...purchaseForm,qty:e.target.value})} placeholder="Quantity" className="border rounded-lg px-3 py-2 text-xs"/><input type="number" min="0" step="0.01" value={purchaseForm.price} onChange={e=>setPurchaseForm({...purchaseForm,price:e.target.value})} placeholder="Price" className="border rounded-lg px-3 py-2 text-xs"/></div><div className="grid grid-cols-2 gap-2"><input type="number" min="0" step="0.01" value={purchaseForm.discount} onChange={e=>setPurchaseForm({...purchaseForm,discount:e.target.value})} placeholder="Discount optional" className="border rounded-lg px-3 py-2 text-xs"/><input type="number" min="0" step="0.01" value={purchaseForm.paidAmount} onChange={e=>setPurchaseForm({...purchaseForm,paidAmount:e.target.value})} placeholder="Paid amount" className="border rounded-lg px-3 py-2 text-xs"/></div><select value={purchaseForm.paymentMethod} onChange={e=>setPurchaseForm({...purchaseForm,paymentMethod:e.target.value})} className="w-full border rounded-lg px-3 py-2 text-xs bg-white">{['Cash','JazzCash','Bank','Credit Account'].map(value=><option key={value}>{value}</option>)}</select><input value={purchaseForm.notes} onChange={e=>setPurchaseForm({...purchaseForm,notes:e.target.value})} placeholder="Notes" className="w-full border rounded-lg px-3 py-2 text-xs"/><div className="bg-slate-50 border rounded-lg p-3 text-xs"><div className="flex justify-between"><span>Gross</span><strong>Rs. {((Number(purchaseForm.qty)||0)*(Number(purchaseForm.price)||0)).toLocaleString()}</strong></div><div className="flex justify-between mt-1"><span>Net Amount</span><strong>Rs. {Math.max(0,(Number(purchaseForm.qty)||0)*(Number(purchaseForm.price)||0)-(Number(purchaseForm.discount)||0)).toLocaleString()}</strong></div></div><button className="w-full bg-slate-900 text-white py-2.5 rounded-lg text-xs font-black">Save Purchase & Increase Stock</button></form><div className="lg:col-span-2 bg-white border rounded-xl p-5 shadow-sm overflow-x-auto"><h3 className="font-black mb-3">Latest Purchases</h3><table className={`w-full text-xs ${compactTables?'neer-compact-table':''}`}><thead className="bg-slate-50"><tr>{['Date / Invoice','Supplier','Item / Qty','Net','Paid','Balance','Method'].map(label=><th key={label} className="p-3 text-left">{label}</th>)}</tr></thead><tbody>{purchases.slice().sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||''))).slice(0,150).map(row=><tr key={row.id} className="border-t"><td className="p-3">{row.date}<span className="block font-mono text-[9px]">{row.invoiceNo}</span></td><td className="p-3 font-black">{row.supplierName}</td><td className="p-3">{row.itemName}<span className="block text-[9px]">{row.qty} Ã— Rs. {row.price}</span></td><td className="p-3 font-black">Rs. {Number(row.netAmount||0).toLocaleString()}</td><td className="p-3 text-emerald-700">Rs. {Number(row.paidAmount||0).toLocaleString()}</td><td className="p-3 text-rose-700">Rs. {Number(row.balance||0).toLocaleString()}</td><td className="p-3">{row.paymentMethod}</td></tr>)}{purchases.length===0&&<tr><td colSpan="7" className="py-12 text-center text-slate-400">No record found</td></tr>}</tbody></table></div></div>}
                  {supplierSubTab==='ledger'&&<div className="grid grid-cols-1 lg:grid-cols-3 gap-4"><form onSubmit={handleSupplierPayment} className="bg-white border rounded-xl p-5 shadow-sm space-y-3"><h3 className="font-black border-b pb-3">Supplier Payment</h3><select value={supplierPaymentForm.supplierId} onChange={e=>setSupplierPaymentForm({...supplierPaymentForm,supplierId:e.target.value})} className="w-full border rounded-lg px-3 py-2 text-xs bg-white" required><option value="">-- Select Supplier --</option>{supplierLedgerSummary.map(row=><option key={row.supplier.id} value={row.supplier.id}>{row.supplier.name} (Payable Rs. {row.balance})</option>)}</select><input type="number" min="0.01" step="0.01" value={supplierPaymentForm.amount} onChange={e=>setSupplierPaymentForm({...supplierPaymentForm,amount:e.target.value})} placeholder="Payment amount" className="w-full border rounded-lg px-3 py-2 text-xs"/><select value={supplierPaymentForm.paymentMethod} onChange={e=>setSupplierPaymentForm({...supplierPaymentForm,paymentMethod:e.target.value})} className="w-full border rounded-lg px-3 py-2 text-xs bg-white">{['Cash','JazzCash','Bank'].map(value=><option key={value}>{value}</option>)}</select><input value={supplierPaymentForm.notes} onChange={e=>setSupplierPaymentForm({...supplierPaymentForm,notes:e.target.value})} placeholder="Notes" className="w-full border rounded-lg px-3 py-2 text-xs"/><button className="w-full bg-emerald-600 text-white py-2.5 rounded-lg text-xs font-black">Post Supplier Payment</button></form><div className="lg:col-span-2 bg-white border rounded-xl p-5 shadow-sm overflow-x-auto"><h3 className="font-black mb-3">Supplier Payables Statement</h3><table className={`w-full text-xs ${compactTables?'neer-compact-table':''}`}><thead className="bg-slate-50"><tr>{['Supplier','Opening','Purchases','Paid','Balance Payable'].map(label=><th key={label} className="p-3 text-left">{label}</th>)}</tr></thead><tbody>{supplierLedgerSummary.map(row=><tr key={row.supplier.id} className="border-t"><td className="p-3 font-black">{row.supplier.name}</td><td className="p-3">Rs. {Number(row.supplier.openingBalance||0).toLocaleString()}</td><td className="p-3">Rs. {row.totalPurchase.toLocaleString()}</td><td className="p-3 text-emerald-700">Rs. {row.paid.toLocaleString()}</td><td className="p-3 font-black text-rose-700">Rs. {row.balance.toLocaleString()}</td></tr>)}</tbody></table><h4 className="font-black mt-5 mb-2">Recent Supplier Payments</h4><table className="w-full text-xs"><thead className="bg-slate-50"><tr>{['Date / Time','Supplier','Amount','Method','Notes'].map(label=><th key={label} className="p-3 text-left">{label}</th>)}</tr></thead><tbody>{supplierPayments.slice().reverse().slice(0,100).map(row=><tr key={row.id} className="border-t"><td className="p-3">{row.date}<span className="block text-[9px]">{row.time}</span></td><td className="p-3 font-black">{row.supplierName}</td><td className="p-3 text-emerald-700 font-black">Rs. {Number(row.amount||0).toLocaleString()}</td><td className="p-3">{row.paymentMethod}</td><td className="p-3">{row.notes}</td></tr>)}</tbody></table></div></div>}
                  {supplierSubTab==='ledger'&&supplierPaymentForm.supplierId&&<div className="bg-white border rounded-xl p-5 shadow-sm overflow-x-auto"><h3 className="font-black mb-3">Bank Statement Style Supplier Ledger</h3><table className={`w-full text-xs ${compactTables?'neer-compact-table':''}`}><thead className="bg-slate-50"><tr>{['Date','Type','Description','Purchase / Debit','Payment / Credit','Method','Running Balance'].map(label=><th key={label} className="p-3 text-left">{label}</th>)}</tr></thead><tbody>{supplierStatementRows.map(row=><tr key={row.id} className="border-t"><td className="p-3">{row.date}</td><td className="p-3 font-black">{row.type}</td><td className="p-3">{row.detail}</td><td className="p-3 text-rose-700">{row.debit?`Rs. ${row.debit.toLocaleString()}`:'-'}</td><td className="p-3 text-emerald-700">{row.credit?`Rs. ${row.credit.toLocaleString()}`:'-'}</td><td className="p-3">{row.method}</td><td className="p-3 font-black">Rs. {row.balance.toLocaleString()}</td></tr>)}{supplierStatementRows.length===0&&<tr><td colSpan="7" className="py-10 text-center text-slate-400">No record found for this supplier.</td></tr>}</tbody></table></div>}
                  {supplierSubTab==='report'&&<div className="bg-white border rounded-xl p-5 shadow-sm"><div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-4"><DateNavigator value={purchaseReportDate} onChange={setPurchaseReportDate} label="Purchase Report Date"/><div className="flex gap-2"><button onClick={()=>exportCSV(`Neer-Purchases-${purchaseReportDate}.csv`,purchases.filter(row=>row.date===purchaseReportDate))} className="bg-emerald-600 text-white px-4 py-2 rounded-lg text-xs font-black">Export</button><button onClick={()=>printBusinessReport('Purchase Report',['Date','Invoice','Supplier','Item','Qty','Price','Discount','Net','Paid','Balance'],purchases.filter(row=>row.date===purchaseReportDate).map(row=>[row.date,row.invoiceNo,row.supplierName,row.itemName,row.qty,row.price,row.discount,row.netAmount,row.paidAmount,row.balance]))} className="bg-sky-600 text-white px-4 py-2 rounded-lg text-xs font-black">Print / PDF</button></div></div><div className="overflow-x-auto"><table className={`w-full text-xs ${compactTables?'neer-compact-table':''}`}><thead className="bg-slate-50"><tr>{['Invoice','Supplier','Item','Qty','Net','Paid','Balance','Method'].map(label=><th key={label} className="p-3 text-left">{label}</th>)}</tr></thead><tbody>{purchases.filter(row=>row.date===purchaseReportDate).map(row=><tr key={row.id} className="border-t"><td className="p-3 font-mono">{row.invoiceNo}</td><td className="p-3 font-black">{row.supplierName}</td><td className="p-3">{row.itemName}</td><td className="p-3">{row.qty}</td><td className="p-3">Rs. {Number(row.netAmount||0).toLocaleString()}</td><td className="p-3 text-emerald-700">Rs. {Number(row.paidAmount||0).toLocaleString()}</td><td className="p-3 text-rose-700">Rs. {Number(row.balance||0).toLocaleString()}</td><td className="p-3">{row.paymentMethod}</td></tr>)}{purchases.filter(row=>row.date===purchaseReportDate).length===0&&<tr><td colSpan="8" className="py-12 text-center text-slate-400">No record found for selected date.</td></tr>}</tbody></table></div></div>}
                </div>
              )}

              {/* DISTRIBUTION MODULE */}
              {activeTab === 'distribution' && (
                <div className="space-y-5 animate-fadeIn font-semibold text-slate-700">
                  <div className="bg-white border border-slate-200 rounded-xl p-2 flex flex-wrap gap-2 shadow-sm">
                    {[
                      ['master','Distributor Master','fa-truck-fast'],
                      ['orders','Distributor Orders','fa-boxes-packing'],
                      ['recovery','Recovery','fa-hand-holding-dollar'],
                      ['ledger','Distributor Ledger','fa-file-invoice-dollar'],
                      ['reports','Reports','fa-chart-column'],
                      ['prices','Prices','fa-tags']
                    ].filter(tab => canOpenDistributionSubTab(tab[0])).map(tab => <button key={tab[0]} type="button" onClick={()=>setDistributionSubTab(tab[0])} className={`px-3 py-2 rounded-lg text-xs font-black flex items-center gap-2 ${distributionSubTab===tab[0]?'bg-sky-600 text-white':'bg-slate-50 text-slate-600 hover:bg-slate-100'}`}><i className={`fa-solid ${tab[2]}`}></i>{tab[1]}</button>)}
                  </div>

                  {distributionSubTab === 'master' && (
                    <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
                      <form onSubmit={handleSaveDistributor} className="bg-white border rounded-xl p-5 shadow-sm space-y-2">
                        <h3 className="font-black border-b pb-3">{distributorEditingId ? 'Edit Distributor' : 'Add Distributor'}</h3>
                        {[
                          ['companyName','Company Name *'],['ownerName','Owner Name'],['mobile','Mobile *'],['alternateMobile','Alternate Mobile'],['cnic','CNIC (Optional)'],['city','City'],['area','Area'],['address','Address'],['route','Route'],['notes','Notes']
                        ].map(field => <input key={field[0]} value={distributorForm[field[0]] || ''} onChange={e=>setDistributorForm({...distributorForm,[field[0]]:e.target.value})} placeholder={field[1]} required={field[0]==='companyName'||field[0]==='mobile'} className="w-full border rounded-lg px-3 py-2 text-xs"/>)}
                        <div className="grid grid-cols-3 gap-2">
                          {['creditLimit','openingBalance','securityDeposit'].map(field => <div key={field}><label className="block text-[9px] font-black uppercase text-slate-500 mb-1">{field.replace(/([A-Z])/g,' $1')}</label><input type="number" min="0" value={distributorForm[field] || 0} onChange={e=>setDistributorForm({...distributorForm,[field]:Number(e.target.value)||0})} className="w-full border rounded-lg px-2 py-2 text-xs"/></div>)}
                        </div>
                        <select value={distributorForm.status || 'Active'} onChange={e=>setDistributorForm({...distributorForm,status:e.target.value})} className="w-full border rounded-lg px-3 py-2 text-xs bg-white"><option>Active</option><option>Inactive</option></select>
                        <div className="flex gap-2"><button className="flex-1 bg-sky-600 text-white py-2.5 rounded-lg text-xs font-black">Save Distributor</button>{distributorEditingId&&<button type="button" onClick={resetDistributorForm} className="px-4 bg-slate-200 rounded-lg text-xs font-black">Cancel</button>}</div>
                      </form>
                      <div className="xl:col-span-2 bg-white border rounded-xl p-5 shadow-sm">
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">{[['Total',distributors.length],['Active',distributors.filter(d=>d.status!=='Inactive').length],['Outstanding',distributorOutstanding.reduce((s,r)=>s+Math.max(0,Number(r.balance)||0),0),'Rs'],['Security',distributors.reduce((s,d)=>s+(Number(d.securityDeposit)||0),0),'Rs']].map(card=><div key={card[0]} className="bg-slate-50 border rounded-xl p-3"><span className="block text-[9px] uppercase text-slate-400 font-black">{card[0]}</span><strong className="text-lg font-black text-sky-700">{card[2]==='Rs'?'Rs. ':''}{Number(card[1]||0).toLocaleString()}</strong></div>)}</div>
                        <div className="flex flex-wrap gap-2 justify-between mb-4"><input value={distributorSearch} onChange={e=>setDistributorSearch(e.target.value)} placeholder="Search distributor, mobile, city, route..." className="flex-1 min-w-[240px] border rounded-lg px-3 py-2 text-xs"/><button onClick={()=>exportCSV('Zahi-Distributors.csv',distributors)} className="bg-emerald-600 text-white px-3 rounded-lg text-[10px] font-black">Export</button></div>
                        <div className="overflow-x-auto"><table className="w-full text-xs min-w-[980px]"><thead className="bg-slate-50"><tr>{['ID / Company','Owner / Mobile','City / Route','Credit / Opening','Deposit','Status','Actions'].map(h=><th key={h} className="p-3 text-left">{h}</th>)}</tr></thead><tbody>{filteredDistributors.map(row=><tr key={row.id} className="border-t"><td className="p-3 font-black">{row.companyName}<span className="block text-[9px] text-slate-400">{row.id}</span></td><td className="p-3">{row.ownerName}<span className="block">{row.mobile}</span></td><td className="p-3">{row.city}<span className="block text-slate-400">{row.route || row.area}</span></td><td className="p-3">Limit Rs. {Number(row.creditLimit||0).toLocaleString()}<span className="block">Opening Rs. {Number(row.openingBalance||0).toLocaleString()}</span></td><td className="p-3">Rs. {Number(row.securityDeposit||0).toLocaleString()}</td><td className="p-3"><span className={`px-2 py-1 rounded-full text-[9px] font-black ${row.status==='Inactive'?'bg-slate-200 text-slate-700':'bg-emerald-50 text-emerald-700'}`}>{row.status||'Active'}</span></td><td className="p-3"><div className="flex flex-wrap gap-1"><button onClick={()=>editDistributor(row)} className="bg-sky-50 text-sky-800 border px-2 py-1 rounded font-black">Edit</button><button onClick={()=>{setDistributorOrderForm({...distributorOrderForm,distributorId:row.id});setDistributionSubTab('orders')}} className="bg-slate-900 text-white px-2 py-1 rounded font-black">Order</button><button onClick={()=>{setDistributorLedgerId(row.id);setDistributionSubTab('ledger')}} className="bg-amber-50 text-amber-800 border px-2 py-1 rounded font-black">Ledger</button><button onClick={()=>disableDistributor(row)} className="bg-slate-100 px-2 py-1 rounded font-black">{row.status==='Inactive'?'Enable':'Disable'}</button><button onClick={()=>deleteDistributor(row)} className="bg-rose-50 text-rose-700 border px-2 py-1 rounded font-black">Delete</button></div></td></tr>)}{filteredDistributors.length===0&&<tr><td colSpan="7" className="py-10 text-center text-slate-400">No distributor found.</td></tr>}</tbody></table></div>
                      </div>
                    </div>
                  )}

                  {distributionSubTab === 'orders' && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                      <form onSubmit={handleSaveDistributorOrder} className="bg-white border rounded-xl p-5 shadow-sm space-y-3">
                        <h3 className="font-black border-b pb-3">Create Distributor Order</h3>
                        <select value={distributorOrderForm.distributorId} onChange={e=>setDistributorOrderForm({...distributorOrderForm,distributorId:e.target.value})} className="w-full border rounded-lg px-3 py-2 text-xs bg-white" required><option value="">Select Distributor</option>{distributors.filter(d=>d.status!=='Inactive').map(d=><option key={d.id} value={d.id}>{d.companyName}</option>)}</select>
                        <select value={distributorOrderForm.productId} onChange={e=>{const p=products.find(x=>x.id===e.target.value);setDistributorOrderForm({...distributorOrderForm,productId:e.target.value,rate:getDistributorPrice(p,distributorOrderForm.unit)})}} className="w-full border rounded-lg px-3 py-2 text-xs bg-white">{products.filter(p => (p.status || (p.active === false ? 'Inactive' : 'Active')) === 'Active').map(p=><option key={p.id} value={p.id}>{p.name} - Pack {inventorySummary[p.id]?.balance||0} - Single {inventorySummary[`${p.id}:Single`]?.balance||0}</option>)}</select>
                        <select value={distributorOrderForm.unit || 'Pack'} onChange={e=>{const unit=e.target.value;const p=products.find(x=>x.id===distributorOrderForm.productId);setDistributorOrderForm({...distributorOrderForm,unit,rate:getDistributorPrice(p,unit)})}} className="w-full border rounded-lg px-3 py-2 text-xs bg-white"><option value="Pack">Pack</option><option value="Single">Single Bottle</option></select>
                        <div className="grid grid-cols-2 gap-2">{[['qty','Paid Qty'],['freeQty','Free Qty'],['rate','Distributor Price'],['discount','Discount'],['paid','Paid Amount']].map(f=><div key={f[0]}><label className="block text-[9px] font-black uppercase text-slate-500 mb-1">{f[1]}</label><input type="number" min="0" step={['qty','freeQty'].includes(f[0])?'1':'0.01'} value={f[0]==='paid' && ['Cash','Bank','JazzCash','EasyPaisa','Online'].includes(distributorOrderForm.paymentMethod) ? distributorCartTotals.total : distributorOrderForm[f[0]]} disabled={f[0]==='paid' && ['Cash','Bank','JazzCash','EasyPaisa','Online'].includes(distributorOrderForm.paymentMethod)} onChange={e=>setDistributorOrderForm({...distributorOrderForm,[f[0]]:Number(e.target.value)||0})} className="w-full border rounded-lg px-3 py-2 text-xs font-bold"/></div>)}</div>
                        <div className="grid grid-cols-2 gap-2"><select value={distributorDiscountMode} onChange={e=>setDistributorDiscountMode(e.target.value)} className="border rounded-lg px-2 py-2 text-xs bg-white font-black"><option value="Rs">Rs Discount</option><option value="%">% Discount</option></select><select value={distributorOrderForm.paymentMethod} onChange={e=>{const method=e.target.value;setDistributorOrderForm({...distributorOrderForm,paymentMethod:method,paid:['Cash','Bank','JazzCash','EasyPaisa','Online'].includes(method)?distributorCartTotals.total:0})}} className="border rounded-lg px-2 py-2 text-xs bg-white font-black">{['Credit','Cash','Bank','JazzCash','EasyPaisa','Cheque','Online','Adjustment'].map(x=><option key={x}>{x}</option>)}</select></div>
                        <select value={distributorOrderForm.status} onChange={e=>setDistributorOrderForm({...distributorOrderForm,status:e.target.value})} className="w-full border rounded-lg px-3 py-2 text-xs bg-white">{['Pending','Delivered','Partial','Cancelled'].map(x=><option key={x}>{x}</option>)}</select>
                        <div className="bg-sky-50 border rounded-xl p-3 text-xs"><div className="flex justify-between"><span>Gross</span><b>Rs. {distributorCartTotals.gross.toLocaleString()}</b></div><div className="flex justify-between"><span>Payable</span><b>Rs. {distributorCartTotals.total.toLocaleString()}</b></div><div className="flex justify-between text-rose-700"><span>Outstanding</span><b>Rs. {distributorCartTotals.remaining.toLocaleString()}</b></div></div>
                        <button type="button" onClick={handleAddDistributorCartItem} className="w-full bg-sky-600 text-white rounded-lg py-2.5 text-xs font-black">Add Product</button>
                        <button className="w-full bg-emerald-600 text-white rounded-lg py-2.5 text-xs font-black">Save Distributor Order</button>
                        {distributorCart.length>0&&<div className="border rounded-xl bg-slate-50 p-3 space-y-2">{distributorCart.map(item=><div key={item.id} className="flex items-center justify-between gap-2 bg-white border rounded-lg p-2 text-[10px]"><div><strong>{item.productName}</strong><span className="block text-slate-500">{item.qty} + {item.freeQty||0} free {item.unit} x Rs. {item.rate}</span></div><div className="flex items-center gap-1"><button type="button" onClick={()=>handleDistributorCartQty(item.id,-1)} className="w-7 h-7 bg-slate-200 rounded">-</button><b>{item.qty}</b><button type="button" onClick={()=>handleDistributorCartQty(item.id,1)} className="w-7 h-7 bg-sky-600 text-white rounded">+</button><button type="button" onClick={()=>setDistributorCart(prev=>prev.filter(row=>row.id!==item.id))} className="text-rose-700 px-2">Remove</button></div></div>)}</div>}
                      </form>
                      <div className="lg:col-span-2 bg-white border rounded-xl p-5 shadow-sm overflow-x-auto">
                        <div className="flex flex-wrap gap-2 justify-between mb-4"><div className="flex gap-2"><DateNavigator value={distributorOrderDate} onChange={setDistributorOrderDate} label="Order Date"/><input value={distributorOrderSearch} onChange={e=>setDistributorOrderSearch(e.target.value)} placeholder="Search invoice/distributor..." className="border rounded-lg px-3 py-2 text-xs"/></div><button onClick={()=>printBusinessReport('Distributor Orders',['Date','Invoice','Distributor','Items','Bill','Paid','Remaining','Status'],filteredDistributorOrders.map(o=>[o.date,o.invoice,o.distributorName,getDistributorOrderItems(o).map(i=>`${i.qty} ${i.unit} ${i.productName}`).join('; '),o.total,o.paid,o.remaining,o.status]))} className="bg-sky-600 text-white px-3 py-2 rounded-lg text-[10px] font-black">Print / PDF</button></div>
                        <table className="w-full text-xs min-w-[1180px] table-fixed"><thead className="bg-slate-50"><tr>{['Date / Invoice','Distributor','Products','Bill','Paid','Remaining','Status','Actions'].map(h=><th key={h} className="p-3 text-left">{h}</th>)}</tr></thead><tbody>{filteredDistributorOrders.slice().reverse().map(o=><tr key={o.id} className="border-t align-top"><td className="p-3">{o.date}<span className="block font-mono text-sky-700">{o.invoice}</span></td><td className="p-3 font-black break-words">{o.distributorName}</td><td className="p-3">{getDistributorOrderItems(o).map(item=><span key={item.id||item.productId} className="block mb-1">{item.productName}<small className="block text-slate-500">Qty {item.qty}{item.freeQty?` + ${item.freeQty} free`:''} {item.unit} @ Rs. {item.rate}</small></span>)}</td><td className="p-3 text-right">Rs. {Number(o.total||0).toLocaleString()}</td><td className="p-3 text-right text-emerald-700">Rs. {Number(o.paid||0).toLocaleString()}</td><td className="p-3 text-right text-rose-700 font-black">Rs. {Number(o.remaining||0).toLocaleString()}</td><td className="p-3">{o.status}</td><td className="p-3"><div className="flex flex-wrap gap-1"><button onClick={()=>handlePrintInvoice({ id:o.invoice, date:o.date, saleTime:o.saleTime, customerName:o.distributorName, customerType:'Distributor', items:getDistributorOrderItems(o).map(item=>({name:item.productName,qty:item.qty,rate:item.rate,amount:item.gross})), subtotal:o.gross, discount:o.discount, total:o.total, previousBalance:o.previousBalance, paidAmount:o.paid, newBalance:o.newBalance, paymentMode:o.paymentMethod, staff:o.user },{forcePreview:true})} className="bg-slate-100 px-2 py-1 rounded font-black">View</button><button onClick={()=>handlePrintInvoice({ id:o.invoice, date:o.date, saleTime:o.saleTime, customerName:o.distributorName, customerType:'Distributor', items:getDistributorOrderItems(o).map(item=>({name:item.productName,qty:item.qty,rate:item.rate,amount:item.gross})), subtotal:o.gross, discount:o.discount, total:o.total, previousBalance:o.previousBalance, paidAmount:o.paid, newBalance:o.newBalance, paymentMode:o.paymentMethod, staff:o.user },{mode:'print'})} className="bg-sky-600 text-white px-2 py-1 rounded font-black">Reprint</button><button onClick={()=>{setDistributorOrderForm({...distributorOrderForm,distributorId:o.distributorId});setDistributorCart(getDistributorOrderItems(o).map(item=>({...item,id:`DLI-${Date.now()}-${item.productId}`})));}} className="bg-amber-50 text-amber-800 border px-2 py-1 rounded font-black">Duplicate</button></div></td></tr>)}{filteredDistributorOrders.length===0&&<tr><td colSpan="8" className="py-10 text-center text-slate-400">No distributor order found.</td></tr>}</tbody></table>
                      </div>
                    </div>
                  )}

                  {distributionSubTab === 'recovery' && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                      <form onSubmit={handleReceiveDistributorRecovery} className="bg-white border rounded-xl p-5 shadow-sm space-y-3"><h3 className="font-black border-b pb-3">Distributor Recovery</h3><select value={distributorPayDistributorId} onChange={e=>{setDistributorPayDistributorId(e.target.value);setDistributorPayInvoiceId('')}} className="w-full border rounded-lg px-3 py-2 text-xs bg-white" required><option value="">Select Distributor</option>{distributorOutstanding.filter(row=>row.balance>0).map(row=><option key={row.distributor.id} value={row.distributor.id}>{row.distributor.companyName} (Rs. {row.balance.toLocaleString()})</option>)}</select><select value={distributorPayInvoiceId} onChange={e=>setDistributorPayInvoiceId(e.target.value)} className="w-full border rounded-lg px-3 py-2 text-xs bg-white"><option value="">Auto allocate to oldest invoice</option>{(selectedDistributorDue?.openOrders||[]).map(order=><option key={order.id} value={order.invoice}>{order.invoice} - Rs. {Number(order.remaining).toLocaleString()}</option>)}</select><input type="number" min="0.01" step="0.01" value={distributorPayAmount} onChange={e=>setDistributorPayAmount(e.target.value)} placeholder="Recovery amount" className="w-full border rounded-lg px-3 py-2 text-xs"/><select value={distributorPayMethod} onChange={e=>setDistributorPayMethod(e.target.value)} className="w-full border rounded-lg px-3 py-2 text-xs bg-white">{['Cash','Bank','JazzCash','EasyPaisa','Cheque','Online','Adjustment'].map(x=><option key={x}>{x}</option>)}</select><input value={distributorPayNotes} onChange={e=>setDistributorPayNotes(e.target.value)} placeholder="Notes" className="w-full border rounded-lg px-3 py-2 text-xs"/><button className="w-full bg-emerald-600 text-white py-2.5 rounded-lg text-xs font-black">Save Recovery & Print Slip</button></form>
                      <div className="lg:col-span-2 bg-white border rounded-xl p-5 shadow-sm overflow-x-auto"><h3 className="font-black mb-3">Distributor Recovery History</h3><table className="w-full text-xs min-w-[760px]"><thead className="bg-slate-50"><tr>{['Date','Time','Ref','Distributor','Method','Amount','Balance'].map(h=><th key={h} className="p-3 text-left">{h}</th>)}</tr></thead><tbody>{distributorPayments.slice().reverse().map(p=><tr key={p.id} className="border-t"><td className="p-3">{p.date}</td><td className="p-3">{p.time}</td><td className="p-3 font-mono">{p.id}</td><td className="p-3 font-black">{p.distributorName}</td><td className="p-3">{p.paymentMethod}</td><td className="p-3 text-emerald-700 font-black">Rs. {Number(p.amount||0).toLocaleString()}</td><td className="p-3 text-rose-700 font-black">{formatLedgerBalance(p.newBalance||0)}</td></tr>)}{distributorPayments.length===0&&<tr><td colSpan="7" className="py-10 text-center text-slate-400">No recovery yet.</td></tr>}</tbody></table></div>
                    </div>
                  )}

                  {distributionSubTab === 'ledger' && (
                    <div className="bg-white border rounded-xl p-5 shadow-sm overflow-x-auto"><div className="flex flex-wrap gap-3 justify-between mb-4"><select value={distributorLedgerId} onChange={e=>setDistributorLedgerId(e.target.value)} className="border rounded-lg px-3 py-2 text-xs bg-white"><option value="">Select Distributor Ledger</option>{distributors.map(row=><option key={row.id} value={row.id}>{row.companyName}</option>)}</select><button onClick={()=>printBusinessReport('Distributor Ledger',['Date','Time','Type','Particulars','Method','Debit','Credit','Balance'],distributorLedgerRows.map(r=>[r.date,r.time,r.type,r.detail,r.method,r.debit,r.credit,r.balance]))} className="bg-sky-600 text-white px-3 py-2 rounded-lg text-[10px] font-black">Print / PDF</button></div><table className="w-full text-xs min-w-[980px] table-fixed"><thead className="bg-slate-900 text-white sticky top-0"><tr>{['Date','Time','Particulars','Method','Debit','Credit','Balance'].map(h=><th key={h} className="p-3 text-left">{h}</th>)}</tr></thead><tbody>{distributorLedgerRows.map((row,index)=><tr key={index} className="border-t"><td className="p-3 whitespace-nowrap">{row.date}</td><td className="p-3 whitespace-nowrap">{row.time}</td><td className="p-3 break-words"><strong>{row.type}</strong><span className="block text-slate-500">{row.detail}</span></td><td className="p-3">{row.method}</td><td className="p-3 text-right text-rose-700">{row.debit?`Rs. ${Number(row.debit).toLocaleString()}`:'-'}</td><td className="p-3 text-right text-emerald-700">{row.credit?`Rs. ${Number(row.credit).toLocaleString()}`:'-'}</td><td className={`p-3 text-right font-black ${Number(row.balance)>0?'text-rose-700':'text-emerald-700'}`}>{formatLedgerBalance(row.balance||0)}</td></tr>)}{!distributorLedgerRows.length&&<tr><td colSpan="7" className="py-12 text-center text-slate-400">Select distributor to view ledger.</td></tr>}</tbody></table></div>
                  )}

                  {distributionSubTab === 'reports' && (
                    <div className="bg-white border rounded-xl p-5 shadow-sm overflow-x-auto"><div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">{[['Sales',financeSummary.distributorSales||0],['Recovery',financeSummary.distributorRecovery||0],['Credit',financeSummary.distributorCredit||0],['Outstanding',financeSummary.distributorOutstanding||0],['Orders',distributorOrders.filter(o=>o.date===checkinDate).length]].map(card=><div key={card[0]} className="bg-slate-50 border rounded-xl p-3"><span className="block text-[9px] uppercase text-slate-400 font-black">{card[0]}</span><strong className="text-lg font-black text-sky-700">{card[0]==='Orders'?'':'Rs. '}{Number(card[1]||0).toLocaleString()}</strong></div>)}</div><button onClick={()=>printBusinessReport('Distribution Report',['Invoice','Date','Distributor','Total','Paid','Remaining','Status'],distributorOrders.map(o=>[o.invoice,o.date,o.distributorName,o.total,o.paid,o.remaining,o.status]))} className="bg-sky-600 text-white px-4 py-2 rounded-lg text-xs font-black mb-3">Print / PDF Report</button><table className="w-full text-xs min-w-[900px]"><thead className="bg-slate-50"><tr>{['Invoice','Date','Distributor','Total','Paid','Remaining','Status'].map(h=><th key={h} className="p-3 text-left">{h}</th>)}</tr></thead><tbody>{distributorOrders.slice().reverse().map(o=><tr key={o.id} className="border-t"><td className="p-3 font-mono">{o.invoice}</td><td className="p-3">{o.date}</td><td className="p-3 font-black">{o.distributorName}</td><td className="p-3">Rs. {Number(o.total||0).toLocaleString()}</td><td className="p-3 text-emerald-700">Rs. {Number(o.paid||0).toLocaleString()}</td><td className="p-3 text-rose-700">Rs. {Number(o.remaining||0).toLocaleString()}</td><td className="p-3">{o.status}</td></tr>)}</tbody></table></div>
                  )}

                  {distributionSubTab === 'prices' && (
                    <div className="bg-white border rounded-xl p-5 shadow-sm overflow-x-auto"><h3 className="font-black mb-3">Distributor Price Structure</h3><p className="text-[10px] text-slate-500 mb-3">Factory Price → Distributor Price → Wholesale Price → Retail Price (MRP)</p><table className="w-full text-xs min-w-[920px]"><thead className="bg-slate-50"><tr>{['Product','Unit','Factory Cost','Distributor Price','Wholesale Price','Retail / MRP','History'].map(h=><th key={h} className="p-3 text-left">{h}</th>)}</tr></thead><tbody>{products.flatMap(product=>['Pack','Single'].map(unit=>{const key=`${product.id}:${unit}`;const row=distributorPrices[key]||{};return <tr key={key} className="border-t"><td className="p-3 font-black">{product.name}</td><td className="p-3">{unit}</td><td className="p-3">Rs. {Number(getUnitCost(product,unit)||0).toLocaleString()}</td><td className="p-3"><input type="number" min="0" value={row.price ?? getDistributorPrice(product,unit)} onChange={e=>{const price=Number(e.target.value)||0;setDistributorPrices(prev=>({...prev,[key]:{price,history:[...(prev[key]?.history||[]),{price,date:new Date().toISOString(),user:currentUser.user}].slice(-50)}}))}} className="w-28 border rounded px-2 py-1 font-bold"/></td><td className="p-3">Rs. {Number(product.wholesalePrice||product.packPrice||product.retail||0).toLocaleString()}</td><td className="p-3">Rs. {Number(unit==='Single'?(product.singlePrice||product.retail):(product.packPrice||product.retail)||0).toLocaleString()}</td><td className="p-3 text-[9px] text-slate-500">{(row.history||[]).slice(-2).map(h=>`Rs. ${h.price}`).join(' -> ') || '-'}</td></tr>}))}</tbody></table></div>
                  )}
                </div>
              )}

              {/* WHOLESALE CUSTOMER REGISTER */}
              {activeTab === 'wholesale' && (
                <div className="bg-white border border-slate-200 rounded-xl p-2 flex flex-wrap gap-2 shadow-sm">
                  {[
                    ['register','Wholesale Customer / Shop Customer Register','fa-store'],
                    ['orders','Wholesale Orders','fa-truck-ramp-box'],
                    ['ledger','Wholesale Ledger','fa-file-invoice-dollar'],
                    ['reports','Wholesale Reports','fa-chart-column']
                  ].filter(tab => canOpenWholesaleSubTab(tab[0])).map(tab => <button key={tab[0]} type="button" onClick={()=>setWholesaleSubTab(tab[0])} className={`px-3 py-2 rounded-lg text-xs font-black flex items-center gap-2 ${wholesaleSubTab===tab[0]?'bg-sky-600 text-white':'bg-slate-50 text-slate-600 hover:bg-slate-100'}`}><i className={`fa-solid ${tab[2]}`}></i>{tab[1]}</button>)}
                </div>
              )}

              {activeTab === 'wholesale' && wholesaleSubTab === 'register' && (
                <div className="space-y-5 animate-fadeIn font-semibold text-slate-700">
                  <div className="grid grid-cols-3 gap-3">{[['Total Wholesale',wholesaleCustomers.length],['Active',wholesaleCustomers.filter(c=>c.status==='Active').length],['Credit Customers',wholesaleCustomers.filter(c=>c.paymentType==='Credit').length]].map(c=><div key={c[0]} className="bg-white border rounded-xl p-4"><p className="text-[9px] uppercase text-slate-400 font-black">{c[0]}</p><p className="text-2xl font-black text-sky-700">{c[1]}</p></div>)}</div>
                  <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
                    <form onKeyDown={handleEnterMoveNext} onSubmit={handleSaveWholesaleCustomer} className="bg-white border rounded-xl p-5 shadow-sm space-y-2"><h3 className="font-black border-b pb-3">{wholesaleEditingId?'Edit Shop':'Add Wholesale Shop'}</h3>{[['businessName','Business Name *'],['ownerName','Owner Name'],['mobile','Mobile *'],['whatsapp','WhatsApp'],['address','Address'],['area','Area / Route'],['map','Google Map Link'],['notes','Notes']].map(f=><input key={f[0]} value={wholesaleForm[f[0]]} onChange={e=>setWholesaleForm({...wholesaleForm,[f[0]]:e.target.value})} placeholder={f[1]} required={f[0]==='businessName'||f[0]==='mobile'} className="w-full border rounded-lg px-3 py-2 text-xs" />)}<div className="grid grid-cols-2 gap-2"><select value={wholesaleForm.businessType} onChange={e=>setWholesaleForm({...wholesaleForm,businessType:e.target.value})} className="border rounded-lg px-2 py-2 text-xs bg-white">{['Shop','Grocery Store','Cafe','Bakery','Restaurant','Hotel','Office','Other'].map(x=><option key={x}>{x}</option>)}</select><select value={wholesaleForm.paymentType} onChange={e=>setWholesaleForm({...wholesaleForm,paymentType:e.target.value})} className="border rounded-lg px-2 py-2 text-xs bg-white"><option>Cash</option><option>Credit</option></select></div><div className="grid grid-cols-2 gap-2"><div><label className="block text-[9px] font-black uppercase text-slate-500 mb-1">Credit Limit (0 = No Limit)</label><input type="number" min="0" value={wholesaleForm.creditLimit} onChange={e=>setWholesaleForm({...wholesaleForm,creditLimit:Number(e.target.value)||0})} placeholder="Allowed Udhaar Limit" className="border rounded-lg px-3 py-2 text-xs w-full"/><p className="text-[9px] text-slate-400 mt-1">Shop ko kitna udhaar allow hai.</p></div><div><label className="block text-[9px] font-black uppercase text-slate-500 mb-1">Account Status</label><select value={wholesaleForm.status} onChange={e=>setWholesaleForm({...wholesaleForm,status:e.target.value})} className="border rounded-lg px-2 py-2 text-xs bg-white w-full"><option>Active</option><option>Inactive</option></select></div></div><div className="flex gap-2"><button className="flex-1 bg-sky-600 text-white py-2.5 rounded-lg text-xs font-black">Save Shop</button>{wholesaleEditingId&&<button type="button" onClick={resetWholesaleForm} className="px-4 bg-slate-200 rounded-lg text-xs">Cancel</button>}</div></form>
                    <div className="xl:col-span-2 bg-white border rounded-xl p-5 shadow-sm"><div className="flex flex-wrap gap-2 justify-between mb-4"><input value={wholesaleSearch} onChange={e=>setWholesaleSearch(e.target.value)} placeholder="Search business, mobile, area or type..." className="flex-1 min-w-[240px] border rounded-lg px-3 py-2 text-xs"/><button onClick={()=>exportCSV('Neer-Wholesale-Customers.csv',wholesaleCustomers)} className="bg-emerald-600 text-white px-3 rounded-lg text-[10px] font-black">Export Excel</button></div><div className="overflow-x-auto"><table className="w-full text-xs"><thead className="bg-slate-50"><tr>{['Shop ID / Business','Owner / Contact','Type / Area','Payment','Status','Actions'].map(h=><th key={h} className="p-3 text-left">{h}</th>)}</tr></thead><tbody>{filteredWholesaleCustomers.map(s=><tr key={s.id} className="border-t"><td className="p-3 font-black">{s.businessName}<span className="block text-[9px] text-slate-400">{s.id}</span></td><td className="p-3">{s.ownerName}<span className="block">{s.mobile}</span></td><td className="p-3">{s.businessType}<span className="block text-slate-400">{s.area}</span></td><td className="p-3">{s.paymentType}<span className="block">Limit: {s.creditLimit||0}</span></td><td className="p-3">{s.status}</td><td className="p-3"><div className="flex flex-wrap gap-1"><button onClick={()=>editWholesaleCustomer(s)} className="bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 px-2 py-1 rounded-lg font-black"><i className="fa-solid fa-pen mr-1"></i>Edit</button><a href={`tel:${s.mobile}`} className="bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 px-2 py-1 rounded-lg font-black"><i className="fa-solid fa-phone mr-1"></i>Call</a><a href={`https://wa.me/92${String(s.whatsapp||s.mobile).replace(/\D/g,'').replace(/^0/,'')}`} target="_blank" rel="noopener noreferrer" className="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 px-2 py-1 rounded-lg font-black"><i className="fa-brands fa-whatsapp mr-1"></i>WhatsApp</a><button onClick={()=>{setWholesaleLedgerShopId(s.id);setActiveTab('ledger')}} className="bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 px-2 py-1 rounded-lg font-black"><i className="fa-solid fa-file-invoice-dollar mr-1"></i>Ledger</button>{currentUser.role==='Admin'&&<button onClick={()=>deleteWholesaleCustomer(s.id)} className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-2 py-1 rounded-lg font-black"><i className="fa-solid fa-trash-can mr-1"></i>Delete</button>}<button onClick={()=>{setWholesaleOrderForm({...wholesaleOrderForm,shopId:s.id});setWholesaleSubTab('orders');setActiveTab('wholesale')}} className="bg-slate-800 hover:bg-slate-900 text-white px-2 py-1 rounded-lg font-black"><i className="fa-solid fa-plus mr-1"></i>Order</button></div></td></tr>)}</tbody></table></div></div>
                  </div>
                  <div className="hidden">
                    <div className="bg-white rounded-xl p-5 border border-amber-200 shadow-sm">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b pb-3 mb-3">
                        <div><h3 className="font-black text-slate-800">Wholesale Shop Ledger</h3><p className="text-[10px] text-slate-400">Shop/cafe ka bill, received payment aur remaining balance verify karein.</p></div>
                        <select value={wholesaleLedgerShopId} onChange={e => setWholesaleLedgerShopId(e.target.value)} className="border rounded-lg px-3 py-2 text-xs bg-white font-bold">
                          <option value="">-- Select Wholesale Shop --</option>
                          {wholesaleCustomers.map(shop => <option key={shop.id} value={shop.id}>{shop.businessName}</option>)}
                        </select>
                      </div>
                      {renderWholesaleLedgerStatementTable(wholesaleShopStatementLogs)}
                    </div>
                    <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b pb-3 mb-3">
                        <div><h3 className="font-black text-slate-800">Bank Statement Style Ledger</h3><p className="text-[10px] text-slate-400">Clean debit / credit / balance view for customer and wholesale transactions.</p></div>
                        <button onClick={()=>printBusinessReport('Payments / Ledger Statement',['Date','Time','Type','Account','Description','Mode','Debit','Credit','Balance'],combinedPaymentLedger.map(r=>[r.date,r.time||'',r.type,r.account,r.detail,r.method,r.debit,r.credit,r.balance]))} className="bg-sky-600 text-white px-3 py-2 rounded-lg text-[10px] font-black">Print / PDF</button>
                      </div>
                      <div className="overflow-x-auto max-h-80 border rounded-xl">
                        <table className="w-full text-xs text-left min-w-[900px]">
                          <thead className="bg-slate-900 text-white sticky top-0"><tr>{['Date','Time','Type','Account','Details','Method','Debit','Credit','Balance'].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead>
                          <tbody>
                            {combinedPaymentLedger.map(row=><tr key={`${row.type}-${row.id}`} className="border-t"><td className="p-3">{row.date}</td><td className="p-3 font-mono text-[10px]">{row.time || '--:--:--'}</td><td className="p-3"><span className={`px-2 py-1 rounded-full text-[9px] font-black ${String(row.type).includes('Wholesale')?'bg-amber-100 text-amber-800':'bg-sky-100 text-sky-800'}`}>{row.type}</span></td><td className="p-3 font-black">{row.account}</td><td className="p-3">{row.detail}</td><td className="p-3">{row.method}</td><td className="p-3 text-right text-rose-700 font-black">{row.debit?`Rs. ${Number(row.debit).toLocaleString()}`:'-'}</td><td className="p-3 text-right text-emerald-700 font-black">{row.credit?`Rs. ${Number(row.credit).toLocaleString()}`:'-'}</td><td className={`p-3 text-right font-black ${Number(row.balance || 0) > 0 ? 'text-rose-700' : Number(row.balance || 0) < 0 ? 'text-emerald-700' : 'text-slate-700'}`}>{row.balance!==''?formatLedgerBalance(row.balance):'-'}</td></tr>)}
                            {combinedPaymentLedger.length===0 && <tr><td colSpan="9" className="py-10 text-center text-slate-400">No ledger records yet.</td></tr>}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'wholesale' && wholesaleSubTab === 'ledger' && (
                <div className="space-y-4 animate-fadeIn">
                  <div className="bg-white rounded-xl p-5 border border-amber-200 shadow-sm">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-3 mb-3">
                      <div><h3 className="font-black text-slate-800">Wholesale Ledger</h3><p className="text-[10px] text-slate-400">Shop bills, recoveries and running balance in one statement.</p></div>
                      <div className="flex flex-wrap gap-2">
                        <select value={wholesaleLedgerShopId} onChange={e => setWholesaleLedgerShopId(e.target.value)} className="border rounded-lg px-3 py-2 text-xs bg-white font-bold"><option value="">-- Select Wholesale Shop --</option>{wholesaleCustomers.map(shop => <option key={shop.id} value={shop.id}>{shop.businessName}</option>)}</select>
                        <button type="button" onClick={()=>printBusinessReport('Wholesale Ledger',['Date','Time','Particulars','Method','Debit','Credit','Balance'],wholesaleShopStatementLogs.map(row=>[row.date,row.time||'',`${row.type} - ${row.detail}`,row.method,row.debit||'',row.credit||'',row.balance]))} className="bg-sky-600 text-white px-4 py-2 rounded-lg text-xs font-black">Print / PDF</button>
                      </div>
                    </div>
                    {renderWholesaleLedgerStatementTable(wholesaleShopStatementLogs)}
                  </div>
                </div>
              )}

              {activeTab === 'wholesale' && wholesaleSubTab === 'reports' && (
                <div className="space-y-4 animate-fadeIn">
                  <div className="bg-white border rounded-xl p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-3"><DateNavigator value={wholesaleOrderDate} onChange={setWholesaleOrderDate} label="Wholesale Report Date" /><div className="flex gap-2"><button type="button" onClick={()=>exportCSV(`MU-Wholesale-Report-${wholesaleOrderDate}.csv`,wholesaleOrders.filter(order=>order.date===wholesaleOrderDate))} className="bg-emerald-600 text-white px-4 py-2 rounded-lg text-xs font-black">Export</button><button type="button" onClick={()=>printBusinessReport('Wholesale Sales Report',['Date','Invoice','Shop','Bill','Paid','Remaining','Status'],wholesaleOrders.filter(order=>order.date===wholesaleOrderDate).map(order=>[order.date,order.invoice,order.shopName,order.total,order.paid,order.remaining,order.status]))} className="bg-sky-600 text-white px-4 py-2 rounded-lg text-xs font-black">Print / PDF</button></div></div>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{(()=>{const rows=wholesaleOrders.filter(order=>order.date===wholesaleOrderDate&&order.status!=='Cancelled');const sales=rows.reduce((sum,row)=>sum+Number(row.total||0),0);const paid=rows.reduce((sum,row)=>sum+Number(row.paid||0),0);const due=rows.reduce((sum,row)=>sum+Number(row.remaining||0),0);return [['Orders',rows.length],['Sales',`Rs. ${sales.toLocaleString()}`],['Received',`Rs. ${paid.toLocaleString()}`],['Outstanding',`Rs. ${due.toLocaleString()}`]].map(card=><div key={card[0]} className="bg-white border rounded-xl p-4"><p className="text-[9px] uppercase text-slate-400 font-black">{card[0]}</p><p className="text-xl font-black text-sky-700">{card[1]}</p></div>)})()}</div>
                  <div className="bg-white border rounded-xl p-5 overflow-x-auto"><table className={`w-full text-xs ${compactTables?'neer-compact-table':''}`}><thead className="bg-slate-50"><tr>{['Invoice','Shop','Products','Bill','Paid','Remaining','Payment','Delivery'].map(h=><th key={h} className="p-3 text-left">{h}</th>)}</tr></thead><tbody>{wholesaleOrders.filter(order=>order.date===wholesaleOrderDate).map(order=><tr key={order.id} className="border-t"><td className="p-3 font-mono font-black">{order.invoice}</td><td className="p-3 font-black">{order.shopName}</td><td className="p-3">{getWholesaleOrderItems(order).map(item=>`${item.qty} ${item.unit||'Pack'} ${item.productName||''}`).join(', ')}</td><td className="p-3">Rs. {Number(order.total||0).toLocaleString()}</td><td className="p-3 text-emerald-700">Rs. {Number(order.paid||0).toLocaleString()}</td><td className="p-3 text-rose-700 font-black">Rs. {Number(order.remaining||0).toLocaleString()}</td><td className="p-3">{order.paymentMethod||order.collectionMode||'Credit'}</td><td className="p-3">{order.status}</td></tr>)}{wholesaleOrders.filter(order=>order.date===wholesaleOrderDate).length===0&&<tr><td colSpan="8" className="py-12 text-center text-slate-400">No wholesale orders on selected date.</td></tr>}</tbody></table></div>
                </div>
              )}

              {/* WHOLESALE ORDERS */}
              {activeTab === 'wholesale' && wholesaleSubTab === 'orders' && (
                <>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 bg-white border rounded-xl p-4 mb-4">
                  <DateNavigator value={wholesaleOrderDate} onChange={setWholesaleOrderDate} label="Wholesale Orders Date" />
                  <DateNavigator value={wholesalePaymentDate} onChange={setWholesalePaymentDate} label="Wholesale Recovery Date" />
                </div>
                {wholesaleCart.length > 0 && <div className="bg-white border border-sky-200 rounded-xl p-4 mb-4"><h3 className="text-xs font-black uppercase text-sky-800 mb-3">Invoice Item Quantity Editor</h3><div className="grid grid-cols-1 md:grid-cols-2 gap-2">{wholesaleCart.map(item=><div key={`qty-${item.id}`} className="flex items-center justify-between border rounded-lg p-2"><div><strong className="block text-xs">{item.productName}</strong><span className="text-[10px] text-slate-500">Rs. {Number(item.rate).toLocaleString()} x {item.qty} = Rs. {Number(item.gross).toLocaleString()}</span></div><div className="flex items-center gap-2"><button type="button" onClick={()=>handleWholesaleCartQty(item.id,-1)} className="w-8 h-8 bg-slate-200 rounded-lg font-black">-</button><strong className="min-w-[24px] text-center">{item.qty}</strong><button type="button" onClick={()=>handleWholesaleCartQty(item.id,1)} className="w-8 h-8 bg-sky-600 text-white rounded-lg font-black">+</button></div></div>)}</div></div>}
                <div className="space-y-5 animate-fadeIn font-semibold text-slate-700"><div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[['Today Sales',wholesaleClosingTotals.sales,'text-slate-800'],['Cash In Hand',wholesaleClosingTotals.cash,'text-emerald-700'],['Online Closing',wholesaleClosingTotals.online,'text-sky-700'],['Outstanding',wholesaleClosingTotals.credit,'text-rose-700']].map(card=><div key={card[0]} className="bg-white border rounded-xl p-3"><span className="block text-[9px] uppercase text-slate-400 font-black">{card[0]}</span><strong className={`text-lg font-black ${card[2]}`}>Rs. {card[1].toLocaleString()}</strong></div>)}</div><div className="grid grid-cols-1 lg:grid-cols-3 gap-5"><form onKeyDown={handleEnterMoveNext} onSubmit={handleSaveWholesaleOrder} className="bg-white border rounded-xl p-5 shadow-sm space-y-3"><div className="border-b pb-3"><h3 className="font-black">Create Wholesale Order</h3><p className="text-[10px] text-slate-400 mt-1">Labels follow karein; bill aur balance automatic calculate hoga.</p></div><div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">1. Wholesale Shop / Customer *</label><select value={wholesaleOrderForm.shopId} onChange={e=>setWholesaleOrderForm({...wholesaleOrderForm,shopId:e.target.value})} className="w-full border rounded-lg px-3 py-2 text-xs bg-white" required><option value="">Select Shop</option>{wholesaleCustomers.filter(c=>c.status==='Active').map(c=><option key={c.id} value={c.id}>{c.businessName}</option>)}</select></div><div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">2. Product / Pack Size *</label><select value={wholesaleOrderForm.productId} onChange={e=>{const p=products.find(x=>x.id===e.target.value);setWholesaleOrderForm({...wholesaleOrderForm,productId:e.target.value,rate:getUnitPrice(p,wholesaleOrderForm.unit)})}} className="w-full border rounded-lg px-3 py-2 text-xs bg-white">{products.filter(p => (p.status || (p.active === false ? 'Inactive' : 'Active')) === 'Active').map(p=><option key={p.id} value={p.id}>{p.name}  -  Pack {inventorySummary[p.id]?.balance||0}  -  Single {inventorySummary[`${p.id}:Single`]?.balance||0}</option>)}</select></div><div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">3. Stock Type / Unit *</label><select value={wholesaleOrderForm.unit || 'Pack'} onChange={e=>{const unit=e.target.value;const p=products.find(x=>x.id===wholesaleOrderForm.productId);setWholesaleOrderForm({...wholesaleOrderForm,unit,rate:getUnitPrice(p,unit)})}} className="w-full border rounded-lg px-3 py-2 text-xs bg-white font-bold"><option value="Pack">Pack</option><option value="Single">Single Bottle</option></select></div><div className="grid grid-cols-2 gap-2">{[['qty','4. Paid Quantity'],['freeQty','5. Free / Scheme Qty'],['rate','6. Rate (Decimal allowed)'],['discount','7. Discount'],['paid','8. Paid Amount (Rs.)']].map(f=><div key={f[0]}><label className="block text-[9px] font-black uppercase text-slate-500 mb-1">{f[1]}</label><input type="number" min="0" step={['qty','freeQty'].includes(f[0])?'1':'0.01'} value={f[0]==='paid' && ['Spot Cash','Online'].includes(wholesaleOrderForm.paymentMethod) ? wholesaleDraftTotals.total : wholesaleOrderForm[f[0]]} disabled={f[0]==='paid' && ['Spot Cash','Online'].includes(wholesaleOrderForm.paymentMethod)} onChange={e=>setWholesaleOrderForm({...wholesaleOrderForm,[f[0]]:Number(e.target.value)||0})} className="w-full border rounded-lg px-3 py-2 text-xs font-bold"/></div>)}</div><div className="bg-white border border-sky-200 rounded-xl p-3 text-[10px]"><label className="block text-[9px] font-black uppercase text-slate-500 mb-2">Discount Mode</label><div className="flex gap-2"><select value={wholesaleDiscountMode} onChange={e=>setWholesaleDiscountMode(e.target.value)} className="w-20 border rounded-lg px-2 py-2 text-xs bg-slate-50 font-black"><option value="Rs">Rs</option><option value="%">%</option></select><span className="flex-1 px-3 py-2 rounded-lg bg-sky-50 border border-sky-100 font-black text-sky-800">Applied: Rs. {Number(wholesaleDraftTotals.discount || 0).toLocaleString()}</span></div></div><div className="grid grid-cols-2 gap-2 bg-sky-50 border border-sky-200 rounded-xl p-3 text-[10px]"><div><span className="block text-slate-500">Invoice Gross</span><strong className="text-sm">Rs. {wholesaleDraftTotals.gross.toLocaleString()}</strong></div><div><span className="block text-slate-500">Discount</span><strong className="text-sm">Rs. {wholesaleDraftTotals.discount.toLocaleString()}</strong></div><div><span className="block text-slate-500">Payable Total</span><strong className="text-base text-sky-800">Rs. {wholesaleDraftTotals.total.toLocaleString()}</strong></div><div><span className="block text-slate-500">Remaining / Udhaar</span><strong className="text-base text-rose-700">Rs. {wholesaleDraftTotals.remaining.toLocaleString()}</strong></div></div><div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">9. Payment Method *</label><select value={wholesaleOrderForm.paymentMethod || 'Spot Cash'} onChange={e=>{const method=e.target.value;setWholesaleOrderForm({...wholesaleOrderForm,paymentMethod:method,paid:['Spot Cash','Online'].includes(method)?wholesaleDraftTotals.total:0})}} className="w-full border rounded-lg px-3 py-2 text-xs bg-white font-bold"><option value="Spot Cash">Spot Cash</option><option value="Cash Pending">Cash Pending</option><option value="Credit">Credit / Udhaar</option><option value="Online">Online Payment</option></select></div><div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">10. Delivery Status</label><select value={wholesaleOrderForm.status} onChange={e=>setWholesaleOrderForm({...wholesaleOrderForm,status:e.target.value})} className="w-full border rounded-lg px-3 py-2 text-xs bg-white">{['Pending','Delivered','Partial','Cancelled'].map(x=><option key={x}>{x}</option>)}</select></div><button type="button" onClick={handleAddWholesaleCartItem} className="w-full bg-sky-600 text-white rounded-lg py-2.5 text-xs font-black">Add Product to Invoice</button><button type="submit" className="w-full bg-emerald-600 text-white rounded-lg py-2.5 text-xs font-black mt-2">Save Full Wholesale Order & Print</button>{wholesaleCart.length > 0 && <div className="border rounded-xl bg-slate-50 p-3 space-y-2"><div className="flex items-center justify-between"><h4 className="text-[10px] font-black uppercase text-slate-500">Invoice Items ({wholesaleCart.length})</h4><button type="button" onClick={()=>setWholesaleCart([])} className="text-[9px] text-red-600 font-black">Clear</button></div>{wholesaleCart.map(item=><div key={item.id} className="flex items-center justify-between gap-2 bg-white border rounded-lg p-2 text-[10px]"><div><strong className="block text-slate-800">{item.productName}</strong><span className="text-slate-500">{item.qty} paid{getSchemeFreeQty(item)>0?` + ${getSchemeFreeQty(item)} free`:''} {item.unit || 'Pack'} x Rs. {Number(item.rate).toLocaleString()}</span></div><div className="text-right"><strong className="block text-sky-700">Rs. {Number(item.gross).toLocaleString()}</strong><button type="button" onClick={()=>handleRemoveWholesaleCartItem(item.id)} className="text-red-600 font-black">Remove</button></div></div>)}</div>}</form><div className="lg:col-span-2 bg-white border rounded-xl p-5 shadow-sm overflow-x-auto"><div className="flex flex-wrap gap-2 justify-between mb-4"><h3 className="font-black">Wholesale Sales & Ledger</h3><div className="flex gap-2"><button onClick={()=>exportCSV('Neer-Wholesale-Sales.csv',wholesaleOrders)} className="bg-emerald-600 text-white px-3 py-2 rounded-lg text-[10px] font-black">Excel</button><button onClick={()=>printBusinessReport('Wholesale Sales Report',['Date','Invoice','Shop','Product','Qty','Bill','Paid','Remaining','Status'],wholesaleOrders.map(o=>[o.date,o.invoice,o.shopName,getWholesaleOrderItems(o).map(i=>`${i.qty} ${i.unit||'Pack'} ${i.productName||''}`).join('; '),getWholesaleOrderItems(o).reduce((a,i)=>a+(Number(i.qty)||0),0),o.total,o.paid,o.remaining,o.status]))} className="bg-sky-600 text-white px-3 py-2 rounded-lg text-[10px] font-black">Print / PDF</button></div></div><div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3"><input value={wholesaleOrderSearch} onChange={e=>setWholesaleOrderSearch(e.target.value)} placeholder="Search invoice, shop or product..." className="border rounded-lg px-3 py-2 text-xs"/><select value={wholesaleOrderStatusFilter} onChange={e=>setWholesaleOrderStatusFilter(e.target.value)} className="border rounded-lg px-3 py-2 text-xs bg-white"><option value="All">All Delivery Status</option>{['Pending','Delivered','Partial','Cancelled'].map(x=><option key={x}>{x}</option>)}</select></div><table className="w-full min-w-[1180px] text-xs table-fixed"><colgroup><col className="w-[125px]"/><col className="w-[190px]"/><col className="w-[330px]"/><col className="w-[95px]"/><col className="w-[105px]"/><col className="w-[115px]"/><col className="w-[135px]"/><col className="w-[285px]"/></colgroup><thead className="bg-slate-50"><tr>{['Date / Invoice','Shop','Product / Qty','Bill','Paid','Remaining','Delivery Status','Actions'].map((h,index)=><th key={h} className={`p-3 text-left whitespace-nowrap ${[3,4,5].includes(index)?'text-right':''}`}>{h}</th>)}</tr></thead><tbody>{filteredWholesaleOrders.slice().reverse().map(o=><tr key={o.id} className="border-t align-top"><td className="p-3 whitespace-nowrap leading-relaxed">{o.date}<span className="block font-mono text-sky-700">{o.invoice}</span></td><td className="p-3 font-black whitespace-normal break-words leading-relaxed">{o.shopName}</td><td className="p-3 whitespace-normal break-words leading-relaxed">{getWholesaleOrderItems(o).map(item=><span key={item.id || item.productId} className="block mb-2"><strong className="break-words">{item.productName || products.find(p=>p.id===(item.productId||item.id))?.name}</strong><span className="block text-[9px] text-slate-500 whitespace-normal">Qty: {getLinePaidQty(item)} paid{getSchemeFreeQty(item)>0?` + ${getSchemeFreeQty(item)} free`:''} {item.unit || 'Pack'}  -  Rate: Rs. {Number(item.rate||0).toLocaleString()}</span></span>)}</td><td className="p-3 text-right whitespace-nowrap">Rs. {Number(o.total||0).toLocaleString()}</td><td className="p-3 text-right whitespace-nowrap text-emerald-700">Rs. {Number(o.paid||0).toLocaleString()}<span className="block text-[9px] text-slate-400 whitespace-normal">{o.paymentMethod || o.collectionMode || 'Credit'}</span></td><td className="p-3 text-right whitespace-nowrap font-black text-rose-700">Rs. {Number(o.remaining||0).toLocaleString()}<span className="block text-[9px] text-slate-400 whitespace-normal">{Number(o.remaining)<=0 ? 'Paid' : (o.paymentStatus || 'Unpaid')}</span></td><td className="p-3"><select value={o.status} onChange={e=>handleWholesaleStatusChange(o,e.target.value)} className="w-full min-w-[115px] border rounded px-2 py-1.5 bg-white text-xs font-bold">{['Pending','Delivered','Partial','Cancelled'].map(x=><option key={x}>{x}</option>)}</select></td><td className="p-3"><div className="flex flex-wrap items-center gap-1.5 min-w-[260px]"><button type="button" onClick={()=>handleWholesaleReceivePayment(o)} disabled={Number(o.remaining)<=0} className="bg-emerald-600 disabled:bg-slate-200 text-white px-2 py-1 rounded text-[9px] font-black whitespace-nowrap">Receive</button><button type="button" onClick={()=>printWholesaleInvoice(o,{forcePreview:true})} className="bg-slate-100 text-slate-700 px-2 py-1 rounded text-[9px] font-black whitespace-nowrap">View</button><button type="button" onClick={()=>printWholesaleInvoice(o,{mode:'print'})} className="bg-sky-600 text-white px-2 py-1 rounded text-[9px] font-black whitespace-nowrap">Reprint</button><button type="button" onClick={()=>printWholesaleInvoice(o,{mode:'pdf'})} className="bg-emerald-600 text-white px-2 py-1 rounded text-[9px] font-black whitespace-nowrap">PDF</button><button type="button" onClick={()=>printWholesaleInvoice(o,{forcePreview:true,duplicate:true})} className="bg-amber-100 text-amber-800 px-2 py-1 rounded text-[9px] font-black whitespace-nowrap">Duplicate</button>{currentUser.role==='Admin'&&<button type="button" onClick={()=>handleAdminEditRecord({recordType:'wholesale-order',id:o.invoice||o.id,date:o.date,amount:o.total})} className="bg-amber-100 text-amber-800 px-2 py-1 rounded text-[9px] font-black whitespace-nowrap">Edit</button>}{currentUser.role==='Admin'&&<button type="button" onClick={()=>handleAdminDeleteWholesaleOrder(o)} className="bg-red-100 text-red-700 px-2 py-1 rounded text-[9px] font-black whitespace-nowrap">Delete</button>}</div></td></tr>)}</tbody></table></div></div><div className="bg-white border rounded-xl p-5"><h3 className="font-black mb-3">Outstanding Balance Report</h3>{wholesaleCustomers.map(s=>{const due=wholesaleOrders.filter(o=>o.shopId===s.id&&o.status!=='Cancelled').reduce((a,o)=>a+(Number(o.remaining)||0),0);return due>0?<div key={s.id} className="flex justify-between border-b py-2 text-xs"><span>{s.businessName} <small className="text-slate-400">{s.mobile}</small></span><strong className="text-rose-700">Rs. {due.toLocaleString()}</strong></div>:null})}</div></div>
                <div className="bg-white border rounded-xl p-5 mt-5"><div className="flex items-center justify-between gap-3 mb-3"><div><h3 className="font-black">Wholesale Recovery / Shop Credit Record</h3><p className="text-[10px] text-slate-500">Only selected date ki wholesale payments. Outstanding invoices upar Receive button se collect karein.</p></div><strong className="text-emerald-700">Rs. {wholesalePaymentLedger.reduce((sum,p)=>sum+(Number(p.amount)||0),0).toLocaleString()}</strong></div><div className="overflow-x-auto"><table className="w-full text-xs"><thead className="bg-slate-50"><tr>{['Date','Time','Payment Ref','Invoice','Shop','Method','Received','Remaining'].map(h=><th key={h} className="p-3 text-left">{h}</th>)}</tr></thead><tbody>{wholesalePaymentLedger.map(p=><tr key={p.id} className="border-t"><td className="p-3">{p.date}</td><td className="p-3 font-mono text-[10px]">{p.time || '--:--:--'}</td><td className="p-3 font-mono">{p.id}</td><td className="p-3 font-black text-sky-700">{p.invoice}</td><td className="p-3">{p.shopName}</td><td className="p-3">{p.method}</td><td className="p-3 font-black text-emerald-700">Rs. {Number(p.amount).toLocaleString()}</td><td className="p-3 font-black text-rose-700">{formatLedgerBalance(p.remaining)}</td></tr>)}{wholesalePaymentLedger.length===0&&<tr><td colSpan="8" className="p-8 text-center text-slate-400">No wholesale recovery found on this date.</td></tr>}</tbody></table></div></div>
                </>
              )}

              {/* TAB 7: PRODUCT CATALOG */}
              {activeTab === 'products' && (
                <div className="space-y-4 animate-fadeIn font-semibold text-slate-700">
                  {viewProduct && <div className="fixed inset-0 z-[170] bg-black/60 p-4 flex items-center justify-center overflow-y-auto"><div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl p-6 my-6"><div className="flex justify-between gap-3 border-b pb-3"><div><h3 className="text-lg font-black">{viewProduct.name}</h3><p className="text-xs font-mono text-sky-700">{viewProduct.id}</p></div><button onClick={()=>setViewProduct(null)} className="w-9 h-9 rounded-lg bg-slate-100"><i className="fa-solid fa-xmark"></i></button></div><div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4 text-xs">{[['Category',viewProduct.category||'Bottle Water'],['Status',viewProduct.status||(viewProduct.active===false?'Inactive':'Active')],['SKU',viewProduct.sku||'-'],['Barcode',viewProduct.barcode||'-'],['Pack Price',`Rs. ${getUnitPrice(viewProduct,'Pack')}`],['Wholesale',`Rs. ${Number(viewProduct.wholesalePrice||0)}`],['Single Cost',`Rs. ${Number((viewProduct.singleCost ?? viewProduct.cost) || 0)}`],['Stock',`${inventorySummary[viewProduct.id]?.balance||0} Pack / ${inventorySummary[`${viewProduct.id}:Single`]?.balance||0} Single`]].map(row=><div key={row[0]} className="border rounded-xl p-3 bg-slate-50"><span className="block text-[9px] uppercase text-slate-400 font-black">{row[0]}</span><strong className="block mt-1 break-words">{row[1]}</strong></div>)}</div><div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4"><div className="border rounded-xl p-4"><h4 className="text-xs font-black mb-2">Price History</h4>{(viewProduct.priceHistory||[]).slice().reverse().slice(0,10).map((row,index)=><p key={index} className="text-[10px] border-t py-1 flex justify-between"><span>{new Date(row.date).toLocaleString()} · {row.user}</span><b>Rs. {row.value}</b></p>)}{!(viewProduct.priceHistory||[]).length&&<p className="text-[10px] text-slate-400">No price changes recorded.</p>}</div><div className="border rounded-xl p-4"><h4 className="text-xs font-black mb-2">Cost History</h4>{(viewProduct.costHistory||[]).slice().reverse().slice(0,10).map((row,index)=><p key={index} className="text-[10px] border-t py-1 flex justify-between"><span>{new Date(row.date).toLocaleString()} · {row.user}</span><b>Rs. {row.value}</b></p>)}{!(viewProduct.costHistory||[]).length&&<p className="text-[10px] text-slate-400">No cost changes recorded.</p>}</div></div><p className="text-[10px] text-slate-500 mt-4">Created: {viewProduct.createdAt?new Date(viewProduct.createdAt).toLocaleString():'-'} by {viewProduct.createdBy||'-'} · Updated: {viewProduct.updatedAt?new Date(viewProduct.updatedAt).toLocaleString():'-'} by {viewProduct.updatedBy||'-'}</p></div></div>}
                  <div className="bg-white border rounded-2xl p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3"><div><h3 className="text-xl font-black text-slate-900">Product Master</h3><p className="text-xs text-slate-500">ERP-style catalog, stock linkage, audit history and live Firebase sync.</p></div><div className="flex flex-wrap gap-2"><input ref={productImportRef} type="file" accept=".csv,.xls,.html" onChange={e=>importProductFile(e.target.files?.[0])} className="hidden"/><button onClick={()=>productImportRef.current?.click()} className="bg-amber-50 text-amber-800 border px-3 py-2 rounded-lg text-[10px] font-black"><i className="fa-solid fa-file-import mr-1"></i>CSV / Excel Import</button><button onClick={exportProductCSV} className="bg-emerald-50 text-emerald-800 border px-3 py-2 rounded-lg text-[10px] font-black">CSV Export</button><button onClick={exportProductExcel} className="bg-sky-600 text-white px-3 py-2 rounded-lg text-[10px] font-black">Excel Export</button></div></div>
                  <div className="grid grid-cols-1 xl:grid-cols-[360px_minmax(0,1fr)] gap-4">
                    <form onSubmit={saveProductMaster} className="bg-white rounded-2xl p-5 border shadow-sm h-fit space-y-3"><div className="flex justify-between border-b pb-3"><div><h3 className="font-black">{editingProductId?'Edit Product Master':'Add Product Master'}</h3><p className="text-[10px] text-slate-400">Product Key is editable; linked records migrate safely.</p></div>{editingProductId&&<button type="button" onClick={resetProductMasterForm} className="text-[10px] text-slate-500 font-black">Cancel</button>}</div><div className="grid grid-cols-2 gap-2">{[['id','Product Key *','text'],['name','Product Name *','text'],['sku','SKU','text'],['barcode','Barcode','text']].map(field=><label key={field[0]} className={field[0]==='name'?'col-span-2':''}><span className="block text-[9px] uppercase font-black text-slate-500 mb-1">{field[1]}</span><input type={field[2]} value={productMasterForm[field[0]]||''} onChange={e=>setProductMasterForm({...productMasterForm,[field[0]]:e.target.value})} className="w-full border rounded-lg px-3 py-2 text-xs" required={field[0]==='id'||field[0]==='name'}/></label>)}</div><div className="grid grid-cols-3 gap-2"><label><span className="block text-[9px] uppercase font-black text-slate-500 mb-1">Category</span><select value={productMasterForm.category} onChange={e=>setProductMasterForm({...productMasterForm,category:e.target.value})} className="w-full border rounded-lg px-2 py-2 text-xs bg-white">{(categorySettings.productCategories||DEFAULT_CATEGORY_SETTINGS.productCategories).map(value=><option key={value}>{value}</option>)}</select></label><label><span className="block text-[9px] uppercase font-black text-slate-500 mb-1">Status</span><select value={productMasterForm.status} onChange={e=>setProductMasterForm({...productMasterForm,status:e.target.value})} className="w-full border rounded-lg px-2 py-2 text-xs bg-white"><option>Active</option><option>Inactive</option></select></label><label><span className="block text-[9px] uppercase font-black text-slate-500 mb-1">Unit Type</span><select value={productMasterForm.unitType} onChange={e=>setProductMasterForm({...productMasterForm,unitType:e.target.value})} className="w-full border rounded-lg px-2 py-2 text-xs bg-white"><option>Bottle</option><option>Pack</option><option>Gallon</option></select></label></div><div className="grid grid-cols-2 gap-2">{[['packPrice','Retail / Pack Price *'],['singlePrice','Single Price'],['wholesalePrice','Wholesale Price'],['dealerPrice','Dealer Price'],['singleCost','Single Unit Cost'],['packUnits','Units Per Pack'],['minimumStock','Minimum Stock'],['reorderLevel','Reorder Level'],['tax','Tax % (Future)']].map(field=><label key={field[0]}><span className="block text-[9px] uppercase font-black text-slate-500 mb-1">{field[1]}</span><input type="number" min="0" step={field[0]==='packUnits'?'1':'0.01'} value={productMasterForm[field[0]]??''} onChange={e=>setProductMasterForm({...productMasterForm,[field[0]]:e.target.value})} className="w-full border rounded-lg px-3 py-2 text-xs" required={field[0]==='packPrice'}/></label>)}</div><label className="block"><span className="block text-[9px] uppercase font-black text-slate-500 mb-1">Product Notes</span><textarea value={productMasterForm.notes||''} onChange={e=>setProductMasterForm({...productMasterForm,notes:e.target.value})} className="w-full border rounded-lg px-3 py-2 text-xs min-h-[70px]"/></label><div className="border rounded-xl p-3 bg-slate-50"><div className="h-24 bg-white border border-dashed rounded-lg flex items-center justify-center overflow-hidden">{productMasterForm.image?<img src={productMasterForm.image} className="max-h-24 max-w-full object-contain"/>:<span className="text-[10px] text-slate-400">No Product Image</span>}</div><label className="mt-2 flex justify-center bg-slate-200 px-3 py-2 rounded-lg text-[10px] font-black cursor-pointer">Upload Product Image<input type="file" accept="image/*" className="hidden" onChange={e=>{const file=e.target.files?.[0];if(!file)return;const reader=new FileReader();reader.onload=()=>setProductMasterForm(prev=>({...prev,image:String(reader.result||'')}));reader.readAsDataURL(file);}}/></label></div><button className="w-full bg-slate-900 text-white py-3 rounded-xl text-xs font-black"><i className="fa-solid fa-floppy-disk mr-1"></i>{editingProductId?'Save Product & Linked Records':'Create Product'}</button></form>
                    <div className="bg-white rounded-2xl p-4 border shadow-sm min-w-0"><div className="grid grid-cols-1 md:grid-cols-4 gap-2 mb-3"><input value={productSearch} onChange={e=>setProductSearch(e.target.value)} placeholder="Search key, name, SKU, barcode..." className="border rounded-lg px-3 py-2 text-xs md:col-span-2"/><select value={productStatusFilter} onChange={e=>setProductStatusFilter(e.target.value)} className="border rounded-lg px-3 py-2 text-xs bg-white"><option>All</option><option>Active</option><option>Inactive</option></select><select value={productSort} onChange={e=>setProductSort(e.target.value)} className="border rounded-lg px-3 py-2 text-xs bg-white"><option value="name-asc">Name A-Z</option><option value="name-desc">Name Z-A</option><option value="updated-desc">Recently Updated</option><option value="created-desc">Recently Created</option><option value="stock-asc">Low Stock First</option></select></div><div className="flex flex-wrap gap-2 mb-3"><button onClick={()=>setProductCategoryFilter('All')} className={`px-3 py-1.5 rounded-full text-[9px] font-black ${productCategoryFilter==='All'?'bg-sky-600 text-white':'bg-slate-100'}`}>All Categories</button>{[...new Set(products.map(product=>product.category||'Bottle Water'))].map(category=><button key={category} onClick={()=>setProductCategoryFilter(category)} className={`px-3 py-1.5 rounded-full text-[9px] font-black ${productCategoryFilter===category?'bg-sky-600 text-white':'bg-slate-100'}`}>{category}</button>)}</div><div className="overflow-x-auto border rounded-xl max-h-[680px]"><table className="neer-responsive-table w-full text-xs min-w-[980px]"><thead className="bg-slate-900 text-white sticky top-0"><tr>{['Product','Category / Unit','Prices','Stock','Status / Dates','Actions'].map(label=><th key={label} className="p-3 text-left">{label}</th>)}</tr></thead><tbody>{filteredProductMaster.map(product=>{const packStock=inventorySummary[product.id]?.balance||0;const singleStock=inventorySummary[`${product.id}:Single`]?.balance||0;const low=packStock<=Number(product.reorderLevel||product.minimumStock||0);return <tr key={product.id} className="border-t align-top"><td data-label="Product" className="p-3 min-w-[220px]"><div className="flex items-center gap-2">{product.image?<img src={product.image} className="w-10 h-10 object-contain border rounded-lg"/>:<span className="w-10 h-10 rounded-lg bg-sky-50 grid place-items-center text-sky-600"><i className="fa-solid fa-bottle-water"></i></span>}<div><strong className="block text-slate-900">{product.name}</strong><span className="block font-mono text-[9px] text-sky-700">{product.id}</span><span className="block text-[9px] text-slate-400">SKU: {product.sku||'-'} · Barcode: {product.barcode||'-'}</span></div></div></td><td data-label="Category / Unit" className="p-3"><strong>{product.category||'Bottle Water'}</strong><span className="block text-[9px] text-slate-400">{product.unitType||'Pack'} · {getPackUnits(product)} units/pack</span></td><td data-label="Prices" className="p-3 min-w-[150px]"><span className="block">Retail: <b>Rs. {getUnitPrice(product,'Pack')}</b></span><span className="block text-sky-700">Wholesale: Rs. {Number(product.wholesalePrice||0)}</span><span className="block text-rose-700 text-[9px]">Cost: Rs. {Number((product.singleCost ?? product.cost) || 0)}</span></td><td data-label="Stock" className="p-3"><strong className={low?'text-rose-700':'text-emerald-700'}>{packStock} Pack</strong><span className="block text-[9px]">{singleStock} Single</span>{low&&<span className="text-[8px] bg-rose-50 text-rose-700 px-2 py-0.5 rounded-full font-black">REORDER</span>}</td><td data-label="Status / Dates" className="p-3 min-w-[150px]"><span className={`px-2 py-1 rounded-full text-[9px] font-black ${(product.status||'Active')==='Inactive'?'bg-slate-200 text-slate-600':'bg-emerald-50 text-emerald-700'}`}>{product.status||(product.active===false?'Inactive':'Active')}</span><span className="block text-[8px] text-slate-400 mt-2">Created {product.createdAt?new Date(product.createdAt).toLocaleDateString():'-'}</span><span className="block text-[8px] text-slate-400">Updated {product.updatedAt?new Date(product.updatedAt).toLocaleDateString():'-'}</span></td><td data-label="Actions" className="p-3"><div className="flex flex-wrap gap-1"><button onClick={()=>setViewProduct(product)} className="bg-slate-100 px-2 py-1.5 rounded text-[9px] font-black">View</button>{currentUser.role==='Admin'&&<button onClick={()=>startProductMasterEdit(product)} className="bg-sky-50 text-sky-700 border px-2 py-1.5 rounded text-[9px] font-black">Edit</button>}{currentUser.role==='Admin'&&<button onClick={()=>duplicateProductMaster(product)} className="bg-violet-50 text-violet-700 border px-2 py-1.5 rounded text-[9px] font-black">Duplicate</button>}{currentUser.role==='Admin'&&<button onClick={()=>toggleProductMasterStatus(product)} className="bg-amber-50 text-amber-700 border px-2 py-1.5 rounded text-[9px] font-black">{product.status==='Inactive'||product.active===false?'Enable':'Disable'}</button>}{currentUser.role==='Admin'&&<button onClick={()=>deleteProductMaster(product)} className="bg-red-50 text-red-700 border px-2 py-1.5 rounded text-[9px] font-black">Delete</button>}</div></td></tr>})}{filteredProductMaster.length===0&&<tr><td colSpan="6" className="py-14 text-center text-slate-400">No products match this search/filter.</td></tr>}</tbody></table></div></div>
                  </div>
                </div>
              )}

              {/* TAB 8: EXPENDITURES GENERAL LEDGER */}
              {activeTab === 'expenses' && (
                <div className="space-y-6 animate-fadeIn font-semibold text-slate-700">
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm h-fit">
                      <h3 className="text-base font-bold text-slate-800 mb-4 border-b pb-3 font-semibold">Record Daily Spend</h3>
                      <form onSubmit={handleAddDailyExpense} className="space-y-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Expense Paid By *</label>
                          <select value={currentUser?.role === 'Staff' ? 'Staff' : expOwnerType} onChange={e => { setExpOwnerType(e.target.value); setExpRiderId(''); }} disabled={currentUser?.role === 'Staff'} className="w-full px-3 py-2 border border-sky-200 rounded-lg text-sm bg-white font-bold">
                            <option value="Staff">Staff Cash</option>
                            <option value="Rider">Rider Cash</option>
                          </select>
                        </div>

                        {(currentUser?.role === 'Staff' || expOwnerType === 'Staff') ? (
                          <div>
                            <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Staff Name / ID *</label>
                            <select value={currentUser?.role === 'Staff' ? currentUser.user : expStaffUser} onChange={e => setExpStaffUser(e.target.value)} disabled={currentUser?.role === 'Staff'} className="w-full px-3 py-2 border border-sky-200 rounded-lg text-sm bg-white font-bold" required>
                              {staff.filter(member=>member.deleted!==true).map(member => <option key={member.id} value={member.user}>{member.user}  -  {member.id}</option>)}
                            </select>
                          </div>
                        ) : (
                          <div>
                            <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Rider Name / ID *</label>
                            <select value={expRiderId} onChange={e => setExpRiderId(e.target.value)} className="w-full px-3 py-2 border border-sky-200 rounded-lg text-sm bg-white font-bold" required>
                              <option value="">-- Select Rider --</option>
                              {riders.filter(rider=>rider.deleted!==true).map(rider => <option key={rider.id} value={rider.id}>{rider.name} - {rider.phone || "No mobile"}</option>)}
                            </select>
                          </div>
                        )}

                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1 font-semibold">Expense Category *</label>
                          <select value={expCategory} onChange={e => setExpCategory(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none font-semibold">
                            {(categorySettings?.expenseCategories || DEFAULT_CATEGORY_SETTINGS.expenseCategories).map(value=><option key={value} value={value}>{value}</option>)}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1 font-semibold">Spend Amount (PKR) *</label>
                          <input type="number" min="1" value={expAmount} onChange={e => setExpAmount(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold bg-white" required />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1 font-semibold">Description</label>
                          <textarea placeholder="Particulars..." value={expDesc} onChange={e => setExpDesc(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white" />
                        </div>

                        <button type="submit" className="w-full bg-slate-900 hover:bg-slate-800 text-white font-bold py-2.5 rounded-lg transition text-sm flex items-center justify-center gap-2">
                          <i className="fa-solid fa-plus text-xs"></i> Save Expenditure
                        </button>
                      </form>
                    </div>

                    <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm lg:col-span-2">
                      <h3 className="text-base font-bold text-slate-800 mb-4 animate-fadeIn font-semibold">Active Daily Spends List</h3>
                      <div className="overflow-x-auto border border-slate-200 rounded-lg font-semibold">
                        <table className="w-full text-sm text-left text-slate-600 border-collapse">
                          <thead className="bg-slate-50 text-xs text-slate-700 uppercase font-semibold border-b">
                            <tr>
                              <th className="px-4 py-3 font-semibold">Category</th>
                              <th className="px-4 py-3 font-semibold">Staff / Rider</th>
                              <th className="px-4 py-3 font-semibold">Description</th>
                              <th className="px-4 py-3 text-right font-semibold">Amount (Rs.)</th>
                              <th className="px-4 py-3 text-center font-semibold">Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {expenses.length === 0 ? (
                              <tr><td colSpan="5" className="text-center py-6 text-slate-400 text-xs italic">No expenditures logged today.</td></tr>
                            ) : (
                              expenses.map(e => (
                                <tr key={e.id} className="border-b hover:bg-slate-50 text-xs font-semibold">
                                  <td className="px-4 py-3 font-bold text-slate-800">{e.category}</td>
                                  <td className="px-4 py-3"><span className="bg-sky-50 text-sky-800 px-2 py-1 rounded-full text-[9px] font-black">{e.spentByName || e.staffUser || e.riderName || 'Unassigned'}{e.expenseOwnerType ? `  -  ${e.expenseOwnerType}` : ''}</span></td>
                                  <td className="px-4 py-3 text-slate-500">{e.desc}</td>
                                  <td className="px-4 py-3 text-right font-bold text-rose-600">Rs. {e.amount.toLocaleString()}</td>
                                  <td className="px-4 py-3 text-center">
                                    <button onClick={() => handleAdminDeleteItem('expense', e.id)} className="text-red-500 hover:bg-red-50 p-1 rounded transition"><i className="fa-solid fa-trash-can"></i></button>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* M&U COMMERCIAL DASHBOARD - UI ONLY; EXISTING CALCULATIONS AND STORAGE REMAIN UNCHANGED */}
              {activeTab === 'dashboard' && (() => {
                const rs = (n) => `Rs ${Math.round(Number(n) || 0).toLocaleString()}`;
                const activeCustomers = customers.filter(c => c && c.deleted !== true && c.status !== 'Deleted');
                const jarsOut = activeCustomers.reduce((sum, c) => sum + Math.max(0, Number(c.emptyGallons) || 0), 0);
                const jarHolders = activeCustomers.filter(c => Number(c.emptyGallons) > 0).sort((a, b) => Number(b.emptyGallons) - Number(a.emptyGallons));
                const debtors = activeCustomers.filter(c => Number(c.creditBalance) > 0).sort((a, b) => Number(b.creditBalance) - Number(a.creditBalance));
                const totalReceivable = debtors.reduce((sum, c) => sum + Number(c.creditBalance || 0), 0);
                const shopDebt = wholesaleCustomers.reduce((sum, shop) => sum + Math.max(0, Number(shop.creditBalance || shop.balance || 0)), 0);
                const todayOrders = dashboardTodayOrders;
                const delivered = todayOrders.filter(o => o.status === 'Delivered').length;
                const pendingAll = todayOrders.filter(o => o.status === 'Pending').length + dashboardTodayWholesaleOrders.filter(o => o.status === 'Pending').length;
                const routeTotal = Number(routeProgressStats.total) || 0;
                const routeDone = Number(routeProgressStats.completed) || 0;
                const routePct = routeTotal ? Math.round(routeDone * 100 / routeTotal) : 0;
                const week = Array.from({ length: 7 }, (_, index) => {
                  const day = new Date(`${checkinDate}T12:00:00`);
                  day.setDate(day.getDate() - (6 - index));
                  const iso = getLocalISODate(day);
                  let sum = {};
                  try { sum = businessCalculationEngine.summarizeRange(iso, iso) || {}; } catch (error) { sum = {}; }
                  return { iso, label: day.toLocaleDateString('en-GB', { weekday: 'short' }), sale: Number(sum.netSales) || 0, rec: Number(sum.recovery) || 0 };
                });
                const weekMax = Math.max(1, ...week.map(w => Math.max(w.sale, w.rec)));
                const weekSale = week.reduce((sum, w) => sum + w.sale, 0);
                const hour = new Date().getHours();
                const greet = hour < 12 ? 'Subah bakhair' : hour < 17 ? 'Assalam o Alaikum' : 'Shaam bakhair';
                const openLedgerFor = (c) => zxOpenKhata(c);
                const openJarsFor = (c) => zxOpenKhata(c);
                const guaranteeTotal = activeCustomers.reduce((sum, c) => sum + Math.max(0, Number(c.securityDeposit) || 0), 0);
                const tints = ['bg-sky-100 text-sky-700','bg-emerald-100 text-emerald-700','bg-amber-100 text-amber-700','bg-violet-100 text-violet-700','bg-rose-100 text-rose-700'];
                const kpis = [
                  canViewDashboardRevenue ? { label:'Aaj ki Sale', value:rs(financeSummary.salesRevenue), sub:`Wholesale ${rs(financeSummary.wholesaleToday)}`, icon:'fa-cart-shopping', tone:'blue', go:()=>openPermittedTab('reports') }
                    : { label:'Aaj ke Orders', value:String(todayOrders.length + dashboardTodayWholesaleOrders.length), sub:'Aap ke hath se', icon:'fa-clipboard-list', tone:'blue', go:()=>openPermittedTab('dispatch') },
                  { label:'Aaj ki Wusooli', value:rs(dashboardTodayRecovery), sub:'Customers se recovery', icon:'fa-hand-holding-dollar', tone:'green', go:()=>openPermittedTab('ledger') },
                  { label:'Deliveries', value:`${delivered} / ${todayOrders.length}`, sub:`${pendingAll} order pending`, icon:'fa-truck-fast', tone:'violet', go:()=>openPermittedTab('daily-checkin') },
                  { label:'Khali Bottles Bahar', value:jarsOut.toLocaleString(), sub:`${jarHolders.length} customers ke paas`, icon:'fa-recycle', tone:'cyan', go:()=>openPermittedTab('gallon-ledger') },
                  ...(canViewDashboardRevenue ? [{ label:'Kul Udhaar Baqi', value:rs(totalReceivable), sub:`${debtors.length} customers${shopDebt ? ` · Shops ${rs(shopDebt)}` : ''}`, icon:'fa-file-invoice-dollar', tone:'amber', go:()=>openPermittedTab('ledger') }] : []),
                  ...(canViewDashboardRevenue && guaranteeTotal > 0 ? [{ label:'Guarantee Jama', value:rs(guaranteeTotal), sub:`${activeCustomers.filter(c => Number(c.securityDeposit) > 0).length} customers ki security`, icon:'fa-shield-heart', tone:'violet', go:()=>openPermittedTab('customers') }] : []),
                  ...(canViewDashboardCash ? [{ label:'Cash & Bank (aaj)', value:rs(financeSummary.cashAndBank), sub:`Cash ${rs(financeSummary.cashToday)} · Online ${rs(financeSummary.onlineToday)}`, icon:'fa-wallet', tone:'slate', go:()=>openPermittedTab('staff-cash-handovers') }] : []),
                  ...(canViewDashboardProfit ? [{ label:'Aaj ka Munafa', value:rs(financeSummary.netProfit), sub:`Kharcha ${rs(financeSummary.dailyExpAmt)}`, icon:'fa-arrow-trend-up', tone:financeSummary.netProfit < 0 ? 'rose' : 'green', go:()=>openPermittedTab('reports') }] : [])
                ];
                const heroActions = [
                  ['Nayi Sale','Counter POS','fa-cash-register',()=>{ setSalesDeskMode('counter'); openPermittedTab('dispatch'); },'dispatch'],
                  ['Route Sheet','Aaj ki delivery','fa-route',()=>openPermittedTab('daily-checkin'),'daily-checkin'],
                  ['Payment Lo','Wusooli darj karein','fa-hand-holding-dollar',()=>openPermittedTab('ledger'),'ledger'],
                  ['Naya Customer','Register karein','fa-user-plus',()=>openPermittedTab('customers'),'customers']
                ].filter(action => canOpenTab(action[4]));
                const recent = [
                  ...todayOrders.map(o => ({ id:o.id, name:o.customerName || 'Walk-in Customer', amount:Number(o.totalBill) || 0, status:o.status || 'Pending', kind:'Order', stamp:o.updatedAt || o.createdAt || `${o.date} ${o.time || ''}` })),
                  ...dashboardTodayWholesaleOrders.map(o => ({ id:o.invoice || o.id, name:o.shopName || 'Wholesale Shop', amount:Number(o.total) || 0, status:o.status || 'Pending', kind:'Wholesale', stamp:o.updatedAt || o.createdAt || `${o.date} ${o.time || ''}` }))
                ].sort((a, b) => String(b.stamp).localeCompare(String(a.stamp))).slice(0, 6);
                return (
                  <div className="zx-dash animate-fadeIn">
                    <div className="zx-hero">
                      <section className="zx-hero-main">
                        <div className="relative z-10">
                          <p className="zx-hero-greet">{greet}, <span className="capitalize">{currentUser?.user}</span> 👋</p>
                          <h2 className="zx-hero-title">{companySettings?.companyName || 'Neer Drinking Water'}</h2>
                          <div className="zx-hero-meta">
                            <span className="zx-pill"><i className="fa-solid fa-calendar-day"></i>{new Date(`${checkinDate}T12:00:00`).toLocaleDateString('en-GB', { weekday:'long', day:'numeric', month:'long', year:'numeric' })}</span>
                            <span className="zx-pill"><i className="fa-solid fa-users"></i>{activeCustomers.length} customers</span>
                            {canViewDashboardRevenue && <span className="zx-pill"><i className="fa-solid fa-chart-line"></i>7 din: {rs(weekSale)}</span>}
                            {!isStaffSession && <button type="button" onClick={handleTriggerDayClose} className="zx-pill hover:bg-white/25"><i className="fa-solid fa-lock"></i>Din Band Karein</button>}
                          </div>
                        </div>
                        <div className="zx-hero-actions">
                          {heroActions.map(action => <button type="button" key={action[0]} onClick={action[3]} className="zx-hero-action"><i className={`fa-solid ${action[2]}`}></i><span>{action[0]}<small>{action[1]}</small></span></button>)}
                        </div>
                      </section>
                      <section className="zx-card zx-ring-card">
                        <div className="zx-card-head w-full"><div className="text-left"><h3 className="zx-card-title">Aaj ka Route</h3><p className="zx-card-sub">{selectedCheckinRoute === 'All' ? 'Tamam routes' : selectedCheckinRoute}</p></div><button type="button" className="zx-link" onClick={()=>openPermittedTab('daily-checkin')}>Kholein →</button></div>
                        <div className="zx-ring" style={{ '--p': routePct }}><div><div><strong>{routePct}%</strong><span>mukammal</span></div></div></div>
                        <div className="zx-ring-stats"><div><b>{routeDone}</b><small>Ho gaye</small></div><div><b>{Math.max(0, routeTotal - routeDone)}</b><small>Baqi</small></div><div><b>{routeTotal}</b><small>Kul</small></div></div>
                      </section>
                    </div>

                    <div className="zx-search">
                      <i className="fa-solid fa-magnifying-glass"></i>
                      <input data-global-search="true" value={globalSearch} onChange={e=>{setGlobalSearch(e.target.value);setGlobalSearchOpen(true)}} onFocus={()=>setGlobalSearchOpen(true)} placeholder="Advanced Search: customer, phone, invoice, order, shop, ledger, product, empty jar or payment..." className="zx-search-input w-full pl-11 pr-4 py-3 bg-white border border-slate-200 rounded-2xl text-xs font-bold shadow-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100" />
                      {globalSearchOpen && globalSearch.trim().length>=2&&<div className="absolute top-12 left-0 right-0 z-[130] bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden"><div className="px-4 py-2 bg-slate-50 border-b flex justify-between text-[9px] font-black text-slate-500 uppercase"><span>Advanced Search Results</span><button type="button" onClick={()=>setGlobalSearchOpen(false)}><i className="fa-solid fa-xmark"></i></button></div><div className="max-h-80 overflow-y-auto">{globalSearchResults.map(result=><button type="button" key={`dashboard-${result.type}-${result.id}`} onClick={()=>handleGlobalSearchOpen(result)} className="w-full text-left px-4 py-3 border-b hover:bg-teal-50 flex items-center justify-between gap-3"><span className="min-w-0"><strong className="block text-xs text-slate-800 truncate">{result.title}</strong><span className="block text-[10px] text-slate-400 truncate">{result.detail}</span></span><span className="shrink-0 text-[9px] font-black text-teal-700 bg-teal-50 px-2 py-1 rounded">{result.type}</span></button>)}{globalSearchResults.length===0&&<div className="p-8 text-center text-xs text-slate-400">No matching record found.</div>}</div></div>}
                    </div>

                    <div className="zx-kpis">
                      {kpis.map(card => <button type="button" key={card.label} onClick={card.go} className={`zx-kpi zx-tone-${card.tone}`}><div className="zx-kpi-top"><span className="zx-kpi-label">{card.label}</span><span className="zx-kpi-icon"><i className={`fa-solid ${card.icon}`}></i></span></div><div className="zx-kpi-value">{card.value}</div><div className="zx-kpi-sub">{card.sub}</div></button>)}
                    </div>

                    <div className="zx-grid-2">
                      {canViewDashboardRevenue ? <section className="zx-card">
                        <div className="zx-card-head"><div><h3 className="zx-card-title">Pichle 7 din</h3><p className="zx-card-sub">Sale aur wusooli ka muqabla</p></div><div className="zx-legend"><span><i style={{ background:'var(--neer-primary)' }}></i>Sale</span><span><i style={{ background:'#10b981' }}></i>Wusooli</span></div></div>
                        <div className="zx-chart">
                          {week.map(w => <div key={w.iso} className={`zx-chart-col ${w.iso === checkinDate ? 'is-today' : ''}`} title={`${w.iso}\nSale: ${rs(w.sale)}\nWusooli: ${rs(w.rec)}`}><div className="zx-chart-bars"><span className="zx-bar zx-bar-sale" style={{ height:`${Math.max(2, w.sale / weekMax * 100)}%` }}></span><span className="zx-bar zx-bar-rec" style={{ height:`${Math.max(2, w.rec / weekMax * 100)}%` }}></span></div><small>{w.iso === checkinDate ? 'Aaj' : w.label}</small></div>)}
                        </div>
                      </section> : <section className="zx-card">
                        <div className="zx-card-head"><div><h3 className="zx-card-title">Mera Aaj ka Kaam</h3><p className="zx-card-sub">Aap ke orders</p></div></div>
                        <div className="zx-list">{todayOrders.slice(0, 6).map(o => <div key={o.id} className="zx-row"><div className="zx-row-main"><strong>{o.customerName || 'Customer'}</strong><span>{o.id}</span></div><span className={`zx-status ${o.status === 'Delivered' ? 'zx-status-done' : 'zx-status-wait'}`}>{o.status}</span></div>)}{!todayOrders.length && <div className="zx-empty"><i className="fa-solid fa-mug-hot"></i>Abhi koi order nahi</div>}</div>
                      </section>}
                      <section className="zx-card">
                        <div className="zx-card-head"><div><h3 className="zx-card-title">Zaroori Baatein</h3><p className="zx-card-sub">Aaj kin cheezon par nazar rakhni hai</p></div></div>
                        {professionalAlerts.slice(0, 5).map(alert => <div key={alert.id} className={`zx-alert is-${alert.level || 'info'}`}><i className={`fa-solid ${alert.icon || 'fa-circle-info'}`}></i><div><strong>{alert.title}</strong><span>{alert.message}</span></div></div>)}
                        {!professionalAlerts.length && <div className="zx-empty"><i className="fa-solid fa-circle-check text-emerald-400"></i>Sab theek hai — koi alert nahi</div>}
                      </section>
                    </div>

                    <div className="zx-grid-3">
                      {canViewDashboardRevenue && <section className="zx-card">
                        <div className="zx-card-head"><div><h3 className="zx-card-title">Sab se zyada Udhaar</h3><p className="zx-card-sub">Kis se paise lene hain</p></div><button type="button" className="zx-link" onClick={()=>openPermittedTab('ledger')}>Sab →</button></div>
                        <div className="zx-list">{debtors.slice(0, 5).map((c, index) => <button type="button" key={c.id} className="zx-row" onClick={()=>openLedgerFor(c)}><span className={`zx-row-avatar ${tints[index % tints.length]}`}>{String(c.name || '?').slice(0, 2)}</span><div className="zx-row-main"><strong>{c.name}</strong><span>{c.phone || c.area || c.id}</span></div><div className="zx-row-end">{rs(c.creditBalance)}</div></button>)}{!debtors.length && <div className="zx-empty"><i className="fa-solid fa-face-smile"></i>Kisi ka udhaar baqi nahi</div>}</div>
                      </section>}
                      <section className="zx-card">
                        <div className="zx-card-head"><div><h3 className="zx-card-title">Khali Bottles kin ke paas</h3><p className="zx-card-sub">Wapas aane wali bottles</p></div><button type="button" className="zx-link" onClick={()=>openPermittedTab('gallon-ledger')}>Sab →</button></div>
                        <div className="zx-list">{jarHolders.slice(0, 5).map((c, index) => <button type="button" key={c.id} className="zx-row" onClick={()=>openJarsFor(c)}><span className={`zx-row-avatar ${tints[(index + 1) % tints.length]}`}>{String(c.name || '?').slice(0, 2)}</span><div className="zx-row-main"><strong>{c.name}</strong><span>{c.area || c.phone || c.id}</span></div><div className="zx-row-end">{Number(c.emptyGallons)}<small>bottles</small></div></button>)}{!jarHolders.length && <div className="zx-empty"><i className="fa-solid fa-recycle"></i>Koi bottle bahar nahi</div>}</div>
                      </section>
                      <section className="zx-card">
                        <div className="zx-card-head"><div><h3 className="zx-card-title">Aaj ki Activity</h3><p className="zx-card-sub">Orders aur wholesale</p></div><button type="button" className="zx-link" onClick={()=>openPermittedTab('dispatch')}>Sab →</button></div>
                        <div className="zx-list">{recent.map(row => <div key={`${row.kind}-${row.id}`} className="zx-row"><span className={`zx-row-avatar ${row.kind === 'Wholesale' ? 'bg-violet-100 text-violet-700' : 'bg-sky-100 text-sky-700'}`}><i className={`fa-solid ${row.kind === 'Wholesale' ? 'fa-store' : 'fa-droplet'}`}></i></span><div className="zx-row-main"><strong>{row.name}</strong><span>{row.kind} · {row.id}</span></div><div className="zx-row-end">{canViewDashboardRevenue ? rs(row.amount) : ''}<small><span className={`zx-status ${row.status === 'Delivered' || row.status === 'Paid' ? 'zx-status-done' : row.status === 'Cancelled' ? 'zx-status-off' : 'zx-status-wait'}`}>{row.status}</span></small></div></div>)}{!recent.length && <div className="zx-empty"><i className="fa-solid fa-clipboard"></i>Aaj abhi koi order nahi hua</div>}</div>
                      </section>
                    </div>

                    <footer className="zx-foot"><span>© 2026 Zahi Apps · Zahi Water Management</span><span><i className="fa-solid fa-shield-halved mr-1 text-emerald-500"></i>100% Offline · Version {APP_VERSION}</span></footer>
                  </div>
                );
              })()}


              {activeTab === 'monthly-bill' && (() => {
                const all = zxAllOrders();
                const routes = Array.from(new Set(customers.map(c => c.area).filter(Boolean))).sort();
                const query = billSearch.trim().toLowerCase();
                const rows = customers
                  .filter(c => c && c.deleted !== true && c.status !== 'Deleted')
                  .filter(c => billRoute === 'All' || c.area === billRoute)
                  .filter(c => !query || [c.name, c.phone, c.id, c.address].some(v => String(v || '').toLowerCase().includes(query)))
                  .map(c => ({ c, m: zxCustomerMonth(c.id, billMonth, all) }))
                  .filter(row => !billOnlyDue || Number(row.c.creditBalance) > 0)
                  .filter(row => row.m.deliveries > 0 || Number(row.c.creditBalance) > 0 || Number(row.c.emptyGallons) > 0)
                  .sort((a, b) => (Number(b.c.creditBalance) || 0) - (Number(a.c.creditBalance) || 0));
                const totals = rows.reduce((t, row) => ({ bottles: t.bottles + row.m.bottles, bill: t.bill + row.m.bill, due: t.due + Math.max(0, Number(row.c.creditBalance) || 0), jars: t.jars + Math.max(0, Number(row.c.emptyGallons) || 0) }), { bottles:0, bill:0, due:0, jars:0 });
                const printBills = (list) => {
                  const plant = zxEscape(zxPlantName());
                  const body = `<div class="head"><div><h1>${plant}</h1><div class="muted">${zxEscape(companySettings?.address || '')} ${zxEscape(companySettings?.phone || '')}</div></div><div><b>Mahana Bill</b><br><span class="muted">${zxEscape(zxMonthLabel(billMonth))}</span></div></div>` +
                    list.map(({ c, m }) => `<div class="bill"><div style="display:flex;justify-content:space-between"><b>${zxEscape(c.name)}</b><span class="muted">${zxEscape(c.phone || '')} · ${zxEscape(c.area || '')}</span></div>
                      <table><tr><th>Bottles</th><th>Deliveries</th><th class="r">Is mahine ka bill</th><th class="r">Kul baqi</th><th class="r">Khali bottles</th></tr>
                      <tr><td>${m.bottles}</td><td>${m.deliveries}</td><td class="r">${zxRs(m.bill)}</td><td class="r tot">${zxRs(Math.max(0, Number(c.creditBalance) || 0))}</td><td class="r">${Number(c.emptyGallons) || 0}</td></tr></table></div>`).join('') +
                    `<p class="muted" style="margin-top:14px">Zahi Water Management · ${new Date().toLocaleString()}</p>`;
                  zxPrintHtml(`Mahana Bill ${billMonth}`, body);
                };
                return (
                  <div className="zx-dash animate-fadeIn">
                    <div className="zx-card">
                      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                        <div><h3 className="zx-card-title text-lg">Mahana Bill · {zxMonthLabel(billMonth)}</h3><p className="zx-card-sub">Har customer ka mahine ka hisaab — WhatsApp par bhejein ya print karein.</p></div>
                        <div className="flex flex-wrap gap-2 items-end">
                          <label className="text-[11px] font-bold text-slate-500">Mahina<input type="month" value={billMonth} onChange={e => setBillMonth(e.target.value || getLocalISODate().slice(0, 7))} className="block mt-1 border rounded-lg px-3 py-2 text-sm" /></label>
                          <label className="text-[11px] font-bold text-slate-500">Route<select value={billRoute} onChange={e => setBillRoute(e.target.value)} className="block mt-1 border rounded-lg px-3 py-2 text-sm min-w-[150px]"><option value="All">Tamam routes</option>{routes.map(r => <option key={r} value={r}>{r}</option>)}</select></label>
                          <label className="text-[11px] font-bold text-slate-500">Dhoondo<input value={billSearch} onChange={e => setBillSearch(e.target.value)} placeholder="Naam / number" className="block mt-1 border rounded-lg px-3 py-2 text-sm" /></label>
                          <label className="flex items-center gap-2 text-xs font-bold text-slate-600 border rounded-lg px-3 py-2.5 bg-white"><input type="checkbox" checked={billOnlyDue} onChange={e => setBillOnlyDue(e.target.checked)} />Sirf baqi wale</label>
                          <button type="button" onClick={() => rows.length ? printBills(rows) : triggerToast('Koi bill nahi.', 'info')} className="bg-sky-600 text-white px-4 py-2.5 rounded-lg text-xs font-black"><i className="fa-solid fa-print mr-1"></i>Sab Print</button>
                        </div>
                      </div>
                    </div>
                    <div className="zx-kpis">
                      {[['Customers', rows.length.toLocaleString(), 'fa-users', 'blue'], ['Bottles (mahina)', totals.bottles.toLocaleString(), 'fa-bottle-water', 'cyan'], ['Bill (mahina)', zxRs(totals.bill), 'fa-file-invoice', 'green'], ['Kul Baqi', zxRs(totals.due), 'fa-file-invoice-dollar', 'amber']].map(k => <div key={k[0]} className={`zx-kpi zx-tone-${k[3]}`}><div className="zx-kpi-top"><span className="zx-kpi-label">{k[0]}</span><span className="zx-kpi-icon"><i className={`fa-solid ${k[2]}`}></i></span></div><div className="zx-kpi-value">{k[1]}</div></div>)}
                    </div>
                    <div className="zx-card mt-4 overflow-x-auto">
                      <table className="w-full text-sm min-w-[860px]">
                        <thead><tr><th className="p-3 text-left">Customer</th><th className="p-3 text-left">Route</th><th className="p-3 text-right">Bottles</th><th className="p-3 text-right">Mahine ka Bill</th><th className="p-3 text-right">Kul Baqi</th><th className="p-3 text-right">Khali Bottles</th><th className="p-3 text-center">Bhejein</th></tr></thead>
                        <tbody>
                          {rows.map(({ c, m }) => <tr key={c.id} className="border-t">
                            <td className="p-3"><button type="button" onClick={() => zxOpenKhata(c)} className="text-left"><strong className="block text-slate-800 hover:underline">{c.name}</strong><span className="text-[11px] text-slate-400">{c.phone || c.id}</span></button></td>
                            <td className="p-3 text-xs">{c.area || '-'}</td>
                            <td className="p-3 text-right font-bold">{m.bottles}<span className="block text-[10px] text-slate-400">{m.deliveries} delivery</span></td>
                            <td className="p-3 text-right font-bold">{zxRs(m.bill)}</td>
                            <td className={`p-3 text-right font-black ${Number(c.creditBalance) > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{zxRs(Math.max(0, Number(c.creditBalance) || 0))}</td>
                            <td className="p-3 text-right">{Number(c.emptyGallons) || 0}</td>
                            <td className="p-3"><div className="flex justify-center gap-1.5"><button type="button" title="WhatsApp" onClick={() => zxSendWhatsApp(c.phone, zxBillMessage(c, billMonth, m))} className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-100"><i className="fa-brands fa-whatsapp text-base"></i></button><button type="button" title="Print" onClick={() => printBills([{ c, m }])} className="w-9 h-9 rounded-lg bg-slate-50 text-slate-600 border"><i className="fa-solid fa-print"></i></button><button type="button" title="Khata" onClick={() => zxOpenKhata(c)} className="w-9 h-9 rounded-lg bg-sky-50 text-sky-700 border border-sky-100"><i className="fa-solid fa-address-card"></i></button></div></td>
                          </tr>)}
                          {!rows.length && <tr><td colSpan="7"><div className="zx-empty"><i className="fa-solid fa-file-invoice"></i>Is mahine/filter mein koi hisaab nahi mila</div></td></tr>}
                        </tbody>
                        {rows.length > 0 && <tfoot><tr className="border-t-2 font-black"><td className="p-3" colSpan="2">Total</td><td className="p-3 text-right">{totals.bottles}</td><td className="p-3 text-right">{zxRs(totals.bill)}</td><td className="p-3 text-right text-rose-600">{zxRs(totals.due)}</td><td className="p-3 text-right">{totals.jars}</td><td></td></tr></tfoot>}
                      </table>
                    </div>
                  </div>
                );
              })()}

              {/* LEGACY DASHBOARD RETAINED AS SAFE FALLBACK, NOT RENDERED */}
              {false && activeTab === 'dashboard' && (
                <div className="space-y-6 animate-fadeIn font-semibold text-slate-700">
                  <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-sm">
                    <div className="flex items-center gap-3 min-w-0">{printSettings?.showLogo !== false && <img src={companySettings?.logo || 'vendor/neer-pos-logo.png'} alt="Company Logo" className="w-12 h-12 object-contain rounded-lg bg-slate-50 border p-1"/>}<div className="min-w-0"><h3 className="text-sm font-black text-slate-800 truncate">{companySettings?.companyName || 'Zahi Water Management'} Dashboard</h3><p className="text-[10px] text-slate-400">{dashboardDateRange.start} to {dashboardDateRange.end}</p></div></div>
                    <div className="flex gap-2 flex-wrap">{['Today','Last 7 Days','Last 30 Days','This Month'].map(range => <button type="button" key={range} onClick={()=>setDashboardRange(range)} className={`px-3 py-2 rounded-lg text-[10px] font-black ${dashboardRange === range ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{range}</button>)}</div>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 neer-professional-grid gap-3">
                    {[
                      ['Today Sales', dashboardProfessionalSummary.sale, 'fa-cart-shopping', 'text-emerald-700', 'bg-emerald-50'],
                      ['Today Recovery', dashboardProfessionalSummary.recovery, 'fa-hand-holding-dollar', 'text-sky-700', 'bg-sky-50'],
                      ['Outstanding', financeSummary.totalCreditOutstanding, 'fa-file-invoice-dollar', 'text-rose-700', 'bg-rose-50'],
                      ['Pending Orders', orders.filter(o => o.status === 'Pending' && o.date === checkinDate).length, 'fa-truck', 'text-amber-700', 'bg-amber-50', false],
                      ['Finished Stock Alert', products.filter(p => ((Number(inventorySummary[p.id]?.balance)||0)+(Number(inventorySummary[`${p.id}:Single`]?.balance)||0)) <= 0).length, 'fa-boxes-stacked', 'text-indigo-700', 'bg-indigo-50', false],
                      ['Store Stock Alert', storeLowStockItems.length, 'fa-triangle-exclamation', 'text-red-700', 'bg-red-50', false],
                      ['Expenses', dashboardProfessionalSummary.expensesTotal, 'fa-receipt', 'text-rose-700', 'bg-rose-50'],
                      ['Net Profit', dashboardProfessionalSummary.netProfit, 'fa-arrow-trend-up', 'text-sky-700', 'bg-slate-900'],
                      ['Last Sync', cloudLastSync ? new Date(cloudLastSync).toLocaleString() : (isCloudOnline ? 'Waiting' : 'Offline'), 'fa-cloud-arrow-up', 'text-sky-700', 'bg-sky-50', 'text'],
                      ['Recent Activity', activityLogs.length ? `${activityLogs.length} logs` : 'No logs', 'fa-clock-rotate-left', 'text-slate-700', 'bg-slate-50', 'text']
                    ].map((card, index) => <div key={card[0]} className={`neer-fit-card rounded-xl p-4 border border-slate-200 shadow-sm flex items-center justify-between ${card[4]}`}>
                      <div className="min-w-0"><p className={`text-[9px] font-black uppercase tracking-wide ${card[4] === 'bg-slate-900' ? 'text-white/70' : 'text-slate-500'}`}>{card[0]}</p><h3 className={`text-lg font-black mt-1 truncate ${card[4] === 'bg-slate-900' ? 'text-white' : card[3]}`}>{card[5] === 'text' ? card[1] : card[5] === false ? Number(card[1] || 0).toLocaleString() : `Rs. ${Number(card[1] || 0).toLocaleString()}`}</h3></div>
                      <i className={`fa-solid ${card[2]} ${card[4] === 'bg-slate-900' ? 'text-white' : card[3]} text-lg opacity-80`}></i>
                    </div>)}
                  </div>
                  {storeLowStockItems.length > 0 && <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-xs text-red-800"><i className="fa-solid fa-triangle-exclamation mr-2"></i><strong>Store Low Stock:</strong> {storeLowStockItems.slice(0,6).map(item => `${item.name} (${storeInventorySummary[item.id]?.balance || 0} ${item.unit})`).join(', ')}</div>}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                    <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm"><h4 className="font-black text-sm text-slate-800">App Health / Sync Status</h4><div className="mt-3 space-y-2 text-xs"><div className="flex justify-between"><span>Mode</span><strong className={isCloudOnline ? 'text-emerald-700' : 'text-slate-600'}>{isCloudOnline ? 'Cloud Mode : ON · Offline Mode : OFF' : 'Cloud Mode : OFF · Offline Mode : ON'}</strong></div><div className="flex justify-between"><span>Uploaded / Downloaded</span><strong>{cloudUploadedCount} / {cloudDownloadedCount}</strong></div><div className="flex justify-between"><span>Last Sync</span><strong className="text-right">{cloudLastSync ? new Date(cloudLastSync).toLocaleString() : 'Not synced yet'}</strong></div>{cloudError && <p className="text-red-600 font-bold">{cloudError}</p>}</div></div>
                    <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm"><h4 className="font-black text-sm text-slate-800">Recent Activity</h4><div className="mt-3 space-y-2 text-xs">{activityLogs.slice(-5).reverse().map(log => <div key={log.id} className="flex justify-between gap-3 border-b pb-1"><span className="truncate"><strong>{log.action}</strong> · {log.module}</span><span className="text-slate-400 whitespace-nowrap">{log.time}</span></div>)}{activityLogs.length===0 && <p className="text-slate-400">No recent activity.</p>}</div></div>
                    <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm"><h4 className="font-black text-sm text-slate-800">Auto Backup Reminder</h4><p className="mt-2 text-xs text-slate-500">Rozana kaam ke end par backup export rakhna safe hai. Last backup: <strong className="text-slate-800">{lastBackupAt ? new Date(lastBackupAt).toLocaleString() : 'Not recorded'}</strong></p><button type="button" onClick={handleExportBackup} className="mt-3 bg-sky-600 text-white px-4 py-2 rounded-lg text-xs font-black">Export Backup Now</button></div>
                  </div>
                  <div className="hidden grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
                    <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm flex items-center justify-between">
                      <div>
                        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Total Active Customers</p>
                        <h3 className="text-2xl font-extrabold text-slate-800 mt-1">{customers.filter(c => c.status !== 'Deleted').length}</h3>
                      </div>
                      <div className="w-12 h-12 rounded-lg bg-sky-100 text-sky-600 flex items-center justify-center"><i className="fa-solid fa-users text-lg"></i></div>
                    </div>
                    <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm flex items-center justify-between">
                      <div>
                        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Total Active Shops</p>
                        <h3 className="text-2xl font-extrabold text-slate-800 mt-1">{wholesaleCustomers.filter(c => c.status === 'Active').length}</h3>
                      </div>
                      <div className="w-12 h-12 rounded-lg bg-teal-100 text-teal-700 flex items-center justify-center"><i className="fa-solid fa-shop text-lg"></i></div>
                    </div>
                    <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm flex items-center justify-between">
                      <div>
                        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Total Stock Available</p>
                        <h3 className="text-2xl font-extrabold text-slate-800 mt-1">{products.reduce((sum,p)=>sum+(Number(inventorySummary[p.id]?.balance)||0)+(Number(inventorySummary[`${p.id}:Single`]?.balance)||0),0)}</h3>
                        <div className="mt-1 max-h-12 overflow-hidden text-[8px] leading-tight text-slate-500 font-bold">
                          {products.slice(0,4).map(p=><span key={p.id} className="block truncate">{p.name}: P {inventorySummary[p.id]?.balance||0} / S {inventorySummary[`${p.id}:Single`]?.balance||0}</span>)}
                        </div>
                      </div>
                      <div className="w-12 h-12 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center"><i className="fa-solid fa-boxes-stacked text-lg"></i></div>
                    </div>

                    <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm flex items-center justify-between">
                      <div>
                        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Pending Dispatches Today</p>
                        <h3 className="text-2xl font-extrabold text-slate-800 mt-1">{orders.filter(o => o.status === 'Pending').length} Pending</h3>
                      </div>
                      <div className="w-12 h-12 rounded-lg bg-amber-100 text-amber-600 flex items-center justify-center"><i className="fa-solid fa-truck text-lg"></i></div>
                    </div>

                    {/* STAFF SECURITY UPGRADE */}
                    {!isStaffSession ? (
                      <>
                        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm flex items-center justify-between animate-fadeIn">
                          <div>
                            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Spot Cash Sales (Today)</p>
                            <h3 className="text-2xl font-extrabold text-slate-800 mt-1">Rs. {financeSummary.cashToday.toLocaleString()}</h3>
                          </div>
                          <div className="w-12 h-12 rounded-lg bg-emerald-100 text-emerald-600 flex items-center justify-center"><i className="fa-solid fa-dollar-sign text-lg"></i></div>
                        </div>

                        <div className="bg-slate-900 text-white rounded-xl p-5 border border-slate-800 shadow-md flex items-center justify-between animate-fadeIn">
                          <div>
                            <p className="text-[10px] text-sky-400 font-bold uppercase tracking-wider">Live Net Profits (Today)</p>
                            <h3 className="text-2xl font-extrabold text-sky-300 mt-1">Rs. {financeSummary.netProfit.toLocaleString()}</h3>
                          </div>
                          <div className="w-12 h-12 rounded-lg bg-slate-800 text-white flex items-center justify-center"><i className="fa-solid fa-arrow-trend-up text-lg text-sky-400"></i></div>
                        </div>
                        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm flex items-center justify-between animate-fadeIn">
                          <div>
                            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Wholesale Sales (Today)</p>
                            <h3 className="text-2xl font-extrabold text-amber-700 mt-1">Rs. {financeSummary.wholesaleToday.toLocaleString()}</h3>
                          </div>
                          <div className="w-12 h-12 rounded-lg bg-amber-100 text-amber-600 flex items-center justify-center"><i className="fa-solid fa-store text-lg"></i></div>
                        </div>
                        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm flex items-center justify-between animate-fadeIn">
                          <div>
                            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Online Received (Today)</p>
                            <h3 className="text-2xl font-extrabold text-sky-700 mt-1">Rs. {financeSummary.onlineToday.toLocaleString()}</h3>
                          </div>
                          <div className="w-12 h-12 rounded-lg bg-sky-100 text-sky-600 flex items-center justify-center"><i className="fa-solid fa-building-columns text-lg"></i></div>
                        </div>
                        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm flex items-center justify-between animate-fadeIn">
                          <div>
                            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Total Credit Outstanding</p>
                            <h3 className="text-2xl font-extrabold text-rose-700 mt-1">Rs. {financeSummary.totalCreditOutstanding.toLocaleString()}</h3>
                          </div>
                          <div className="w-12 h-12 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center"><i className="fa-solid fa-file-invoice-dollar text-lg"></i></div>
                        </div>
                        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm flex items-center justify-between animate-fadeIn">
                          <div>
                            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Total Expenses (Today)</p>
                            <h3 className="text-2xl font-extrabold text-rose-700 mt-1">Rs. {financeSummary.dailyExpAmt.toLocaleString()}</h3>
                          </div>
                          <div className="w-12 h-12 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center"><i className="fa-solid fa-receipt text-lg"></i></div>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm flex items-center justify-between animate-fadeIn">
                          <div>
                            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Route Completed Runs</p>
                            <h3 className="text-2xl font-extrabold text-emerald-600 mt-1">
                              {orders.filter(o => o.status === 'Delivered' && o.date === checkinDate).length} Confirmed
                            </h3>
                          </div>
                          <div className="w-12 h-12 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center"><i className="fa-solid fa-circle-check text-lg"></i></div>
                        </div>

                        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm flex items-center justify-between animate-fadeIn">
                          <div>
                            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Empty Jars Outstanding</p>
                            <h3 className="text-2xl font-extrabold text-amber-600 mt-1">{totalEmptyJarsCalculated} Jars</h3>
                          </div>
                          <div className="w-12 h-12 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center"><i className="fa-solid fa-rotate-left text-lg"></i></div>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* DEDICATED RIDER REGISTRY */}
              {activeTab === 'riders' && !isStaffSession && (
                <div className="space-y-6 animate-fadeIn font-semibold text-slate-700">
                  <div className="bg-white rounded-2xl p-6 border border-sky-200 shadow-sm">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b pb-4 mb-5">
                      <div><h3 className="text-lg font-extrabold text-slate-800"><i className="fa-solid fa-id-card text-sky-600 mr-2"></i>Rider Details</h3><p className="text-xs text-slate-400 mt-1">Add, update or deactivate delivery riders. Old rider reports remain safe.</p></div>
                      <span className="bg-sky-100 text-sky-800 px-3 py-1.5 rounded-full text-[10px] font-black">{activeRiders.length} ACTIVE RIDERS</span>
                    </div>
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                      <form onSubmit={handleRegisterRider} className="space-y-3 bg-slate-50 border rounded-xl p-4 h-fit">
                        <h4 className="font-black text-sm text-slate-800">{editingRiderId ? 'Update Rider' : 'Add New Rider'}</h4>
                        <div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Rider Full Name *</label><input value={riderName} onChange={e => setRiderName(e.target.value)} className="w-full px-3 py-2 border rounded-lg bg-white text-sm" required /></div>
                        <div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Mobile Number</label><input value={riderPhone} onChange={e => setRiderPhone(e.target.value)} className="w-full px-3 py-2 border rounded-lg bg-white text-sm" /></div>
                        <div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Address</label><input value={riderVehicle} onChange={e => setRiderVehicle(e.target.value)} placeholder="Rider address" className="w-full px-3 py-2 border rounded-lg bg-white text-sm" /></div>
                        <div className="flex gap-2">
                          <button type="submit" className="flex-1 bg-sky-600 hover:bg-sky-700 text-white py-2.5 rounded-lg text-xs font-bold"><i className={`fa-solid ${editingRiderId ? 'fa-floppy-disk' : 'fa-plus'} mr-1`}></i>{editingRiderId ? 'Save Details' : 'Add Rider'}</button>
                          {editingRiderId && <button type="button" onClick={handleCancelEditRider} className="px-4 bg-slate-200 text-slate-700 rounded-lg text-xs font-bold">Cancel</button>}
                        </div>
                      </form>
                      <div className="lg:col-span-2 overflow-x-auto border rounded-xl max-h-[430px]">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-slate-50 border-b sticky top-0"><tr><th className="p-3">Rider</th><th className="p-3">Contact</th><th className="p-3">Address</th><th className="p-3 text-center">Actions</th></tr></thead>
                          <tbody>
                            {riders.filter(rider=>rider.deleted!==true).map(rider => <tr key={rider.id} className="border-b"><td className="p-3 font-extrabold text-slate-800">{rider.name}<span className="block text-[9px] text-slate-400">{rider.phone || "No mobile"}</span></td><td className="p-3">{rider.phone || '-'}</td><td className="p-3 font-bold">{rider.vehicle || '-'}</td><td className="p-3"><div className="flex justify-center gap-2 flex-wrap"><button onClick={() => handleStartEditRider(rider)} className="px-3 py-1.5 rounded-lg bg-sky-100 text-sky-800 text-[9px] font-black"><i className="fa-solid fa-pen mr-1"></i>EDIT</button><button onClick={() => handleToggleRider(rider.id)} className={`px-3 py-1.5 rounded-lg text-[9px] font-black ${rider.active !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>{rider.active !== false ? 'ACTIVE' : 'INACTIVE'}</button><button onClick={()=>handleDeleteRider(rider)} className="px-3 py-1.5 rounded-lg bg-red-50 text-red-700 border text-[9px] font-black">DELETE</button></div></td></tr>)}
                            {riders.filter(rider=>rider.deleted!==true).length === 0 && <tr><td colSpan="4" className="text-center py-12 text-slate-400">No rider yet. Add the first rider from this form.</td></tr>}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 10: STAFF + RIDER DAY-END & CASH VALIDATION */}
              {activeTab === 'staff-cash-handovers' && hasPermission('cash-sheet') && (
                <div className="space-y-6 animate-fadeIn font-semibold text-slate-700">
                  <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-4 mb-5">
                      <div><h3 className="text-lg font-extrabold text-slate-800"><i className="fa-solid fa-user-shield text-sky-600 mr-2"></i>Staff Cash Desk</h3><p className="text-xs text-slate-400 mt-1">Verify office/counter cash. Reverse Verification opens a confirmed record for checking again.</p></div>
                      <DateNavigator value={riderReportDate} onChange={value => { setRiderReportDate(value); setRiderCashInputs({}); }} label="Cash Desk Date" />
                    </div>
                    <div className="overflow-x-auto border rounded-xl">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 border-b"><tr><th className="p-3">Staff</th><th className="p-3 text-right">Counter / Spot Cash</th><th className="p-3 text-right">Recovery</th><th className="p-3 text-right">Online Report</th><th className="p-3 text-right">Credit Report</th><th className="p-3 text-right">Expenses (-)</th><th className="p-3 text-right">Cash in Hand</th><th className="p-3 text-center">Verification</th></tr></thead>
                        <tbody>{staff.map(member => { const cash = staffCollectionsMap[member.user] || { total: 0, grossCash: 0, expenses: 0, spotSales: 0, recovery: 0, online: 0, credit: 0, isHandedOver: false }; return <tr key={member.id} className="border-b"><td className="p-3 font-extrabold text-slate-800">{member.user}<span className="block text-[9px] text-slate-400">{member.role}  -  {member.id}</span></td><td className="p-3 text-right font-bold">Rs. {cash.spotSales.toLocaleString()}</td><td className="p-3 text-right font-bold">Rs. {cash.recovery.toLocaleString()}</td><td className="p-3 text-right font-bold text-sky-700">Rs. {cash.online.toLocaleString()}</td><td className="p-3 text-right font-bold text-amber-700">Rs. {cash.credit.toLocaleString()}</td><td className="p-3 text-right font-bold text-red-600">Rs. {cash.expenses.toLocaleString()}</td><td className="p-3 text-right font-black text-sky-700">Rs. {cash.total.toLocaleString()}</td><td className="p-3 text-center">{cash.isHandedOver ? <div><span className="block text-[9px] font-black text-emerald-700 mb-1">VERIFIED</span><button onClick={() => handleReopenStaffHandover(member.user)} className="text-[9px] font-bold text-red-600 underline">Reverse Verification</button></div> : <button onClick={() => handleVerifyStaffHandover(member.user, cash.total)} className="bg-sky-600 text-white px-3 py-2 rounded-lg text-[10px] font-bold">Verify Cash</button>}</td></tr>; })}</tbody>
                      </table>
                    </div>
                  </div>
                  <div className="bg-white rounded-2xl p-6 border border-sky-200 shadow-sm">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-4 mb-5">
                      <div><h3 className="text-lg font-extrabold text-slate-800"><i className="fa-solid fa-motorcycle text-sky-600 mr-2"></i>Rider Day-End Control</h3><p className="text-xs text-slate-400 mt-1">Name-by-name orders, expected cash, physical receiving, difference and recheck.</p></div>
                      <DateNavigator value={riderReportDate} onChange={value => { setRiderReportDate(value); setRiderCashInputs({}); }} label="Rider Report Date" />
                    </div>

                    <div className="grid grid-cols-2 lg:grid-cols-8 gap-3 mb-5">
                      <div className="border rounded-xl p-3"><p className="text-[9px] uppercase text-slate-400 font-black">Assigned</p><p className="text-xl font-black text-sky-700">{riderDayTotals.assigned}</p></div>
                      <div className="border rounded-xl p-3"><p className="text-[9px] uppercase text-slate-400 font-black">Delivered</p><p className="text-xl font-black text-sky-700">{riderDayTotals.delivered}</p></div>
                      <div className="border rounded-xl p-3"><p className="text-[9px] uppercase text-slate-400 font-black">Pending</p><p className="text-xl font-black text-amber-600">{riderDayTotals.pending}</p></div>
                      <div className="border rounded-xl p-3"><p className="text-[9px] uppercase text-slate-400 font-black">Rider Expenses</p><p className="text-lg font-black text-red-600">Rs. {riderDayTotals.expenses.toLocaleString()}</p></div>
                      <div className="border rounded-xl p-3"><p className="text-[9px] uppercase text-slate-400 font-black">Online Report</p><p className="text-lg font-black text-sky-700">Rs. {riderDayTotals.onlineAmount.toLocaleString()}</p></div>
                      <div className="border rounded-xl p-3"><p className="text-[9px] uppercase text-slate-400 font-black">Credit Report</p><p className="text-lg font-black text-amber-700">Rs. {riderDayTotals.creditAmount.toLocaleString()}</p></div>
                      <div className="border rounded-xl p-3"><p className="text-[9px] uppercase text-slate-400 font-black">Expected Cash</p><p className="text-lg font-black text-sky-700">Rs. {riderDayTotals.expectedCash.toLocaleString()}</p></div>
                      <div className="border rounded-xl p-3 col-span-2 lg:col-span-1"><p className="text-[9px] uppercase text-slate-400 font-black">Confirmed Cash</p><p className="text-lg font-black text-slate-800">Rs. {riderDayTotals.receivedCash.toLocaleString()}</p></div>
                    </div>

                    <div className="overflow-x-auto border rounded-xl">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead className="bg-slate-50 border-b"><tr><th className="p-3">Rider</th><th className="p-3 text-center">Orders</th><th className="p-3 text-right">Cash Orders</th><th className="p-3 text-right">Recovery</th><th className="p-3 text-right">Online Report</th><th className="p-3 text-right">Credit Report</th><th className="p-3 text-right">Expenses (-)</th><th className="p-3 text-right">Cash in Hand</th><th className="p-3 text-right">Physical Cash</th><th className="p-3 text-center">Confirmation</th></tr></thead>
                        <tbody>
                          {riderDayStats.filter(row => row.rider.active !== false || row.assigned > 0 || row.handover).map(row => (
                            <tr key={row.rider.id} className="border-b hover:bg-slate-50 align-top">
                              <td className="p-3"><div className="font-extrabold text-slate-800">{row.rider.name}</div><div className="text-[9px] text-slate-400">{row.rider.phone || row.rider.vehicle || "No mobile/address"}</div></td>
                              <td className="p-3 text-center"><div className="font-black text-sky-700">{row.delivered}/{row.assigned} delivered</div><div className="text-[9px] text-amber-600">{row.pending} pending  -  {row.udhaarOrders} udhaar</div></td>
                              <td className="p-3 text-right font-bold">Rs. {row.orderCash.toLocaleString()}</td>
                              <td className="p-3 text-right font-bold">Rs. {row.recoveryCash.toLocaleString()}</td>
                              <td className="p-3 text-right font-bold text-sky-700">Rs. {row.onlineAmount.toLocaleString()}</td>
                              <td className="p-3 text-right font-bold text-amber-700">Rs. {row.creditAmount.toLocaleString()}</td>
                              <td className="p-3 text-right font-bold text-red-600">Rs. {row.expenses.toLocaleString()}</td>
                              <td className="p-3 text-right font-black text-sky-700">Rs. {row.expectedCash.toLocaleString()}</td>
                              <td className="p-3 text-right min-w-[130px]">
                                {row.handover ? <div><span className="font-black">Rs. {row.receivedCash.toLocaleString()}</span><span className={`block text-[9px] ${row.difference === 0 ? 'text-emerald-600' : 'text-red-600'}`}>{row.difference === 0 ? 'Balanced' : `Difference Rs. ${row.difference.toLocaleString()}`}</span></div> : <input type="number" min="0" value={riderCashInputs[row.rider.id] ?? row.expectedCash} onChange={e => setRiderCashInputs(prev => ({ ...prev, [row.rider.id]: e.target.value }))} className="w-full px-2 py-1.5 border rounded-lg text-right font-bold" />}
                              </td>
                              <td className="p-3 text-center">
                                {row.handover ? <div><span className="block bg-sky-100 text-sky-800 rounded-full px-2 py-1 text-[9px] font-black mb-1">CONFIRMED</span><button onClick={() => handleReopenRiderHandover(row.rider.id)} className="text-[9px] font-bold text-red-600 underline">Recheck</button></div> : <button onClick={() => handleVerifyRiderHandover(row.rider.id)} disabled={row.assigned === 0} className="bg-sky-600 text-white px-3 py-2 rounded-lg text-[10px] font-bold disabled:bg-slate-300">Confirm Cash</button>}
                              </td>
                            </tr>
                          ))}
                          {riders.length === 0 && <tr><td colSpan="10" className="text-center py-12 text-slate-400">Open the Riders tab and add your first rider.</td></tr>}
                        </tbody>
                      </table>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-4"><i className="fa-solid fa-circle-info text-sky-600 mr-1"></i>Day Close no longer blocks on rider cash. Unverified rider cash remains available here for later confirmation.</p>
                  </div>
                </div>
              )}

              {/* TAB 11: AUDIT REPORTS */}
              {activeTab === 'reports' && hasPermission('reports') && (
                <div className="space-y-6 animate-fadeIn font-semibold text-slate-700">
                  <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b pb-4 mb-6">
                      <div>
                        <h3 className="text-base font-bold text-slate-800">Business Statement Reports</h3>
                        <p className="text-xs text-slate-400 mt-1">Audit daily flows, revenue cost variables, and expenditures.</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-4 gap-3 mb-6 bg-slate-50 border rounded-xl p-4">
                      <DateNavigator value={reportStart} onChange={setReportStart} label="Report From Date" />
                      <DateNavigator value={reportEnd} onChange={setReportEnd} label="Report To Date" />
                      <button type="button" onClick={()=>{setAppliedReportStart(reportStart);setAppliedReportEnd(reportEnd);triggerToast(`Report searched: ${reportStart} to ${reportEnd}`, 'success');}} className="bg-sky-600 hover:bg-sky-700 text-white px-4 py-2.5 rounded-lg text-xs font-black self-end"><i className="fa-solid fa-magnifying-glass mr-1"></i> Search Report</button>
                      <div>
                        <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Report Filter</label>
                        <select value={reportFilterType} onChange={e=>setReportFilterType(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs font-bold">
                          {['All','Sales','Wholesale','Recovery','Online','Expenses','FixedOverhead'].map(type=><option key={type} value={type}>{type}</option>)}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 lg:grid-cols-6 gap-4 mb-6 text-xs font-semibold">
                      <div className="bg-emerald-50 p-4 border border-emerald-200 rounded-xl"><p className="text-[10px] text-emerald-700 font-bold uppercase">Cash In Hand</p><h4 className="text-lg font-bold text-emerald-800 mt-1">Rs. {closingPaymentSummary.cash.toLocaleString()}</h4></div>
                      <div className="bg-sky-50 p-4 border border-sky-200 rounded-xl"><p className="text-[10px] text-sky-700 font-bold uppercase">Online Closing</p><h4 className="text-lg font-bold text-sky-800 mt-1">Rs. {closingPaymentSummary.online.toLocaleString()}</h4></div>
                      <div className="bg-slate-50 p-4 border rounded-xl">
                        <p className="text-[10px] text-slate-400 font-bold uppercase">Total Invoiced Revenue</p>
                        <h4 className="text-lg font-bold text-slate-800 mt-1">Rs. {reportsAuditTrail.revenueSum.toLocaleString()}</h4>
                      </div>
                      <div className="bg-slate-50 p-4 border rounded-xl">
                        <p className="text-[10px] text-slate-400 font-bold uppercase">Material Costs Sum</p>
                        <h4 className="text-lg font-bold text-slate-800 mt-1">Rs. {reportsAuditTrail.costSum.toLocaleString()}</h4>
                      </div>
                      <div className="bg-slate-50 p-4 border rounded-xl">
                        <p className="text-[10px] text-slate-400 font-bold uppercase">Operating Expenditures</p>
                        <h4 className="text-lg font-bold text-slate-800 mt-1">Rs. {reportsAuditTrail.expenseSum.toLocaleString()}</h4>
                      </div>
                      <div className="bg-emerald-50 border-emerald-100 p-4 border rounded-xl">
                        <p className="text-[10px] text-emerald-700 font-bold uppercase">Adjusted Net Profits</p>
                        <h4 className="text-lg font-bold text-emerald-800 mt-1">Rs. {reportsAuditTrail.netProfitSum.toLocaleString()}</h4>
                      </div>
                    </div>

                    <div className="overflow-x-auto border rounded-lg">
                      <table className="w-full text-xs text-left border-collapse text-slate-600">
                        <thead className="bg-slate-50 text-xs text-slate-700 uppercase font-semibold border-b">
                          <tr>
                            <th className="px-4 py-3 font-semibold">Timestamp</th>
                            <th className="px-4 py-3 font-semibold">Classification</th>
                            <th className="px-4 py-3 font-semibold">Description</th>
                            <th className="px-4 py-3 text-right font-semibold">Inflow (In)</th>
                            <th className="px-4 py-3 text-right font-semibold">Outflow (Out)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {reportsAuditTrail.list.map((log, i) => (
                            <tr key={i} className="border-b hover:bg-slate-50 text-xs font-semibold">
                              <td className="px-4 py-3 text-slate-400">{log.date}</td>
                              <td className="px-4 py-3"><span className="px-2 py-0.5 rounded bg-sky-50 text-sky-800 font-bold border border-sky-100">{log.type}</span></td>
                              <td className="px-4 py-3 text-slate-700 font-medium">{log.desc}</td>
                              <td className="px-4 py-3 text-right text-emerald-600 font-bold">{log.cashIn > 0 ? "Rs. " + log.cashIn.toLocaleString() : '-'}</td>
                              <td className="px-4 py-3 text-right text-rose-600 font-bold">{log.cashOut > 0 ? "Rs. " + log.cashOut.toLocaleString() : '-'}</td>
                            </tr>
                          ))}
                          {reportsAuditTrail.list.length === 0 && (
                            <tr>
                              <td colSpan="5" className="px-4 py-8 text-center text-slate-400 font-bold">Selected date range me abhi koi report record nahi hai.</td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 12: STAFF PORTAL */}
              {activeTab === 'staff' && canOpenTab('staff') && (
                <div className="space-y-6 animate-fadeIn font-semibold text-slate-700">
                  <div className="bg-white border rounded-xl p-3 flex flex-wrap gap-2">
                    {[['company','Company'],['modules','Modules On/Off'],['owner','Owner Control'],['receipt','Print Settings'],['device','Device Management'],['backup','Backup'],['recycle','Recycle Bin'],['notifications','Notifications'],['categories','Dynamic Lists'],['staff-permissions','Staff & Permissions'],['store-settings','Store Inventory Settings'],['theme','Theme'],['activity','Audit Log']].filter(tab => canOpenSettingsSubTab(tab[0])).map(tab=><button key={tab[0]} type="button" onClick={()=>setSettingsSubTab(tab[0])} className={`px-3 py-2 rounded-lg text-[10px] font-black ${settingsSubTab===tab[0]?'bg-sky-600 text-white':'bg-slate-100 text-slate-600'}`}>{tab[1]}</button>)}
                  </div>

                  {settingsSubTab==='company'&&<div className="bg-white border rounded-xl p-6"><h3 className="font-black text-lg">Company Settings</h3><p className="text-xs text-slate-500 mt-1">Receipt, dashboard, PDF aur print branding yahan se control hogi. Offline JSON mein save aur Firebase sync dono active hain.</p><div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-5 mt-4"><div className="border rounded-xl p-4 bg-slate-50 text-center"><img src={companySettings?.logo || 'vendor/neer-pos-logo.png'} alt="Company Logo" className="max-h-24 max-w-full object-contain mx-auto mb-3"/><label className="inline-flex items-center justify-center gap-2 bg-sky-600 text-white px-4 py-2 rounded-lg text-[10px] font-black cursor-pointer"><i className="fa-solid fa-upload"></i> Upload Logo<input type="file" accept="image/*" className="hidden" onChange={e=>handleImageUploadSetting(e.target.files?.[0], 'company', 'logo')}/></label><button type="button" onClick={()=>updateCompanySetting('logo','')} className="block mx-auto mt-2 text-[10px] font-black text-slate-500">Use Default Logo</button><button type="button" onClick={saveCompanySettingsNow} className="block mx-auto mt-2 bg-emerald-600 text-white px-3 py-2 rounded-lg text-[10px] font-black">Save Logo / QR</button></div><div><div className="grid grid-cols-1 md:grid-cols-2 gap-3">{[['companyName','Company Name'],['phone','Phone'],['address','Address'],['email','Email'],['receiptFooter','Receipt Footer']].map(field=><div key={field[0]}><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">{field[1]}</label><input value={(companySettings||{})[field[0]]||''} onChange={e=>updateCompanySetting(field[0],e.target.value)} className="w-full border rounded-lg px-3 py-2 text-xs"/></div>)}</div><button type="button" onClick={saveCompanySettingsNow} className="mt-4 bg-emerald-600 text-white px-4 py-2 rounded-lg text-xs font-black">Save Company Settings</button></div></div><div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4"><div className="border rounded-xl p-4"><p className="text-[9px] uppercase text-slate-400 font-black">Software Brand</p><p className="font-black mt-1">{companySettings?.softwareName || 'Zahi Water Management'}</p></div><div className="border rounded-xl p-4"><p className="text-[9px] uppercase text-slate-400 font-black">Support Email</p><p className="font-black mt-1 break-all">{companySettings?.supportEmail || 'mandu.softwearsolutions@gmail.com'}</p></div><div className="border rounded-xl p-4"><p className="text-[9px] uppercase text-slate-400 font-black">Business Date</p><p className="font-black mt-1">{checkinDate}</p></div></div></div>}
                  {settingsSubTab==='modules'&&<div className="bg-white border rounded-xl p-6"><h3 className="font-black text-lg">Modules On / Off</h3><p className="text-xs text-slate-500 mt-1">Jo module aap use nahi karte usay band kar dein — menu saaf aur simple rahega. Data kabhi delete nahi hota, dobara on karne par sab wapas aa jata hai.</p><div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 mt-5">{ZAHI_MODULE_OPTIONS.map(([id,label,icon])=>{const on=moduleSettings[id]!==false;return <button key={id} type="button" onClick={()=>{if(!isAdminSession)return triggerToast('Sirf Admin modules on/off kar sakta hai.','error');setModuleSettings(prev=>({...prev,[id]:!on}));recordActivity(on?'Module disabled':'Module enabled','Settings',label);}} className={`flex items-center justify-between gap-3 border rounded-xl p-4 text-left transition ${on?'bg-emerald-50 border-emerald-200':'bg-slate-50 border-slate-200 opacity-80'}`}><span className="flex items-center gap-3"><span className={`w-10 h-10 rounded-lg flex items-center justify-center ${on?'bg-emerald-600 text-white':'bg-slate-200 text-slate-500'}`}><i className={`fa-solid ${icon}`}></i></span><span><span className="block font-black text-sm text-slate-800">{label}</span><span className="block text-[10px] text-slate-500">{on?'Menu mein nazar aa raha hai':'Band hai (data mehfooz)'}</span></span></span><span className={`relative w-11 h-6 rounded-full shrink-0 ${on?'bg-emerald-500':'bg-slate-300'}`}><span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${on?'left-[22px]':'left-0.5'}`}></span></span></button>})}</div><p className="text-[10px] text-slate-500 mt-4">Dashboard, Daily Route Sheet, Dispatch & Counter POS, Customers, Empty Jars, Payments / Ledger aur Reports hamesha on rehte hain.</p></div>}
                  {settingsSubTab==='owner'&&<div className="bg-white border rounded-xl p-6"><h3 className="font-black text-lg">Owner Control Center</h3><p className="text-xs text-slate-500 mt-1">Company, print, backup, device aur sync safety ka quick status.</p><div className="grid grid-cols-1 md:grid-cols-4 gap-3 mt-4">{[['Company',companySettings?.companyName || 'Zahi Water Management'],['Printer',printSettings?.printerName || 'Default Windows Printer'],['Current Device',currentDevice?.name || currentDeviceId],['Backup',lastBackupAt ? new Date(lastBackupAt).toLocaleString() : 'No backup yet']].map(card=><div key={card[0]} className="border rounded-xl p-4 bg-slate-50"><p className="text-[9px] uppercase text-slate-400 font-black">{card[0]}</p><p className="font-black mt-1 break-words">{card[1]}</p></div>)}</div><div className="flex flex-wrap gap-2 mt-4"><button onClick={()=>setSettingsSubTab('company')} className="bg-sky-600 text-white px-4 py-2 rounded-lg text-xs font-black">Company Settings</button><button onClick={()=>setSettingsSubTab('receipt')} className="bg-slate-900 text-white px-4 py-2 rounded-lg text-xs font-black">Print Settings</button><button onClick={()=>setSettingsSubTab('backup')} className="bg-emerald-600 text-white px-4 py-2 rounded-lg text-xs font-black">Backup Safety</button><button onClick={()=>setSettingsSubTab('device')} className="bg-amber-600 text-white px-4 py-2 rounded-lg text-xs font-black">Device Control</button></div></div>}
                  {settingsSubTab==='receipt'&&<div className="bg-white border rounded-xl p-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3"><div><h3 className="font-black text-lg">Advanced Print & Receipt Center</h3><p className="text-xs text-slate-500 mt-1">Thermal printer settings are saved offline and synced through Firebase settings.</p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={savePrintSettingsNow} className="bg-emerald-600 text-white px-4 py-2 rounded-lg text-xs font-black">Save Printer Settings</button><button type="button" onClick={resetPrinterSettingsNow} className="bg-red-600 text-white px-4 py-2 rounded-lg text-xs font-black">Reset Printer Settings</button><button type="button" onClick={previewTestReceipt} className="bg-slate-900 text-white px-4 py-2 rounded-lg text-xs font-black"><i className="fa-solid fa-eye mr-1"></i>Preview</button><button type="button" onClick={printTestReceipt} className="bg-sky-600 text-white px-4 py-2 rounded-lg text-xs font-black"><i className="fa-solid fa-print mr-1"></i>Test Print</button></div></div>
                    <div className="grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-5 mt-5">
                      <div className="space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          <div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Default Printer</label><input value={printSettings?.printerName||''} onChange={e=>updatePrintSetting('printerName',e.target.value)} placeholder="Default Windows Printer / POS-80" className="w-full border rounded-lg px-3 py-2 text-xs"/></div>
                          <div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Paper Size</label><select value={printSettings?.paperSize||'80mm'} onChange={e=>updatePrintSetting('paperSize',e.target.value)} className="w-full border rounded-lg px-3 py-2 text-xs bg-white"><option>58mm</option><option>80mm</option></select></div>
                          <div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Copies</label><input type="number" min="1" max="5" value={printSettings?.copies||1} onChange={e=>updatePrintSetting('copies',Math.max(1,Number(e.target.value)||1))} className="w-full border rounded-lg px-3 py-2 text-xs"/></div>
                          <div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Receipt Template</label><select value={printSettings?.template||'Professional Thermal'} onChange={e=>updatePrintSetting('template',e.target.value)} className="w-full border rounded-lg px-3 py-2 text-xs bg-white"><option>Professional Thermal</option><option>Compact Thermal</option><option>Detailed Ledger</option></select></div>
                          <div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Font Size</label><input type="number" min="6" max="24" value={printSettings?.fontSize||12} onChange={e=>updatePrintSetting('fontSize',Number(e.target.value)||12)} className="w-full border rounded-lg px-3 py-2 text-xs"/></div>
                          <div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Line Spacing</label><input type="number" min="1" max="2" step="0.05" value={printSettings?.lineSpacing||1.25} onChange={e=>updatePrintSetting('lineSpacing',Number(e.target.value)||1.25)} className="w-full border rounded-lg px-3 py-2 text-xs"/></div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {[
                            ['headerLine1','showHeaderLine1','headerLine1FontSize','Header Line 1',printSettings?.headerText || companySettings?.companyName || 'Zahi Water Management',14],
                            ['headerLine2','showHeaderLine2','headerLine2FontSize','Header Line 2',`Contact: ${companySettings?.phone || ''}`,10],
                            ['footerLine1','showFooterLine1','footerLine1FontSize','Footer Line 1',DEFAULT_PRINT_SETTINGS.footerLine1,8],
                            ['footerLine2','showFooterLine2','footerLine2FontSize','Footer Line 2','T&C: Kindly verify all items and quantities before checkout.',9],
                            ['footerLine3','showFooterLine3','footerLine3FontSize','Footer Line 3',printSettings?.footerText || companySettings?.receiptFooter || 'Thank you for choosing NEER.',9]
                          ].map(row=><div key={row[0]} className="border rounded-xl p-3 bg-slate-50"><div className="flex items-center justify-between gap-2 mb-2"><label className="text-[10px] font-black uppercase text-slate-500">{row[3]}</label><label className="flex items-center gap-1.5 text-[9px] font-black text-slate-600"><input type="checkbox" checked={printSettings?.[row[1]]!==false} onChange={e=>updatePrintSetting(row[1],e.target.checked)}/>{printSettings?.[row[1]]!==false?'ON':'OFF'}</label></div><div className="grid grid-cols-[1fr_76px] gap-2"><input value={printSettings?.[row[0]] ?? row[4]} onChange={e=>updatePrintSetting(row[0],e.target.value)} className="w-full border rounded-lg px-3 py-2 text-xs bg-white"/><label className="text-[8px] font-black text-slate-400"><span className="block mb-1">FONT PX</span><input type="number" min="6" max="24" value={printSettings?.[row[2]]||row[5]} onChange={e=>updatePrintSetting(row[2],Math.max(6,Math.min(24,Number(e.target.value)||row[5])))} className="w-full border rounded-lg px-2 py-1.5 text-xs bg-white"/></label></div></div>)}
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">{[['showLogo','Show Logo'],['showQr','Show QR'],['showPreviousBalance','Previous Balance'],['autoPrint','Auto Print']].map(row=><label key={row[0]} className="flex items-center gap-2 border rounded-lg px-3 py-2 text-[10px] font-black"><input type="checkbox" checked={Boolean(printSettings?.[row[0]])} onChange={e=>updatePrintSetting(row[0],e.target.checked)}/>{row[1]}</label>)}</div>
                      </div>
                      <div className="border rounded-xl p-4 bg-slate-50 text-center"><div className="h-32 flex items-center justify-center border border-dashed rounded-lg bg-white overflow-hidden">{printSettings?.paymentQr?<img src={printSettings.paymentQr} alt="Payment QR" className="max-h-28 max-w-full object-contain"/>:<span className="text-[10px] text-slate-400 font-black">No Payment QR Uploaded</span>}</div><label className="inline-flex items-center justify-center gap-2 bg-slate-900 text-white px-4 py-2 rounded-lg text-[10px] font-black cursor-pointer mt-3"><i className="fa-solid fa-qrcode"></i>Upload QR<input type="file" accept="image/*" className="hidden" onChange={e=>handleImageUploadSetting(e.target.files?.[0], 'print', 'paymentQr')}/></label><button type="button" onClick={()=>updatePrintSetting('paymentQr','')} className="block mx-auto mt-2 text-[10px] font-black text-slate-500">Remove QR</button><button type="button" onClick={savePrintSettingsNow} className="block mx-auto mt-2 bg-emerald-600 text-white px-3 py-2 rounded-lg text-[10px] font-black">Save Logo / QR</button><p className="text-[9px] text-slate-400 mt-3">Company logo is managed in Company Settings.</p></div>
                    </div>
                  </div>}
                  {settingsSubTab==='firebase'&&<div className="bg-white border rounded-xl p-6"><div className="flex flex-col md:flex-row md:items-center justify-between gap-3"><div><h3 className="font-black text-lg">Firebase / Cloud Sync</h3><p className="text-xs text-slate-500 mt-1">Offline JSON remains primary. New Store, Supplier, Purchase, Permission and Activity modules use the same equal-device record sync.</p></div><div className="flex gap-2"><button onClick={handleToggleCloudOnline} disabled={cloudBusy} className={`px-4 py-2 rounded-lg text-xs font-black text-white ${isCloudOnline?'bg-amber-600':'bg-sky-600'}`}>{cloudBusy?'Connecting...':isCloudOnline?'Turn Offline Mode ON':'Turn Cloud Mode ON'}</button><button onClick={handleManualCloudSync} className="px-4 py-2 rounded-lg text-xs font-black text-white bg-emerald-600">Sync Now</button></div></div><div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4"><input value={fbProjectId} onChange={e=>setFbProjectId(e.target.value)} placeholder="Firebase Project ID" className="border rounded-lg px-3 py-2 text-xs"/><input type="password" value={fbApiKey} onChange={e=>setFbApiKey(e.target.value)} placeholder="API Key" className="border rounded-lg px-3 py-2 text-xs"/><input value={fbAuthDomain} onChange={e=>setFbAuthDomain(e.target.value)} placeholder="Auth Domain" className="border rounded-lg px-3 py-2 text-xs"/></div><button type="button" onClick={e=>handleSaveCloudSettings({preventDefault:()=>{}})} className="mt-3 bg-slate-900 text-white px-4 py-2 rounded-lg text-xs font-black">Save Cloud Settings</button><div className="mt-4 bg-slate-50 border rounded-xl p-4 text-xs"><p><strong>Status:</strong> {cloudStatus}</p><p className="mt-1"><strong>Last Sync:</strong> {cloudLastSync?new Date(cloudLastSync).toLocaleString():'Not synced yet'}</p><p className="mt-1"><strong>Uploaded / Downloaded:</strong> {cloudUploadedCount} / {cloudDownloadedCount}</p><div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-2 border-t pt-3"><p><strong>Last Upload:</strong> {syncDebugInfo.lastUploadModule || '-'} · {syncDebugInfo.lastRecordId || '-'}</p><p><strong>Last Download:</strong> {syncDebugInfo.lastDownloadModule || '-'} · {syncDebugInfo.lastRecordId || '-'}</p><p><strong>Pending Queue:</strong> {syncDebugInfo.pendingQueueCount ?? getPendingSyncQueue().length}</p><p><strong>Listeners:</strong> {syncDebugInfo.listenerActive ? 'Active' : 'Inactive'} · Devices {syncDebugInfo.connectedDevicesCount || 0}</p><p><strong>Local / Remote Records:</strong> {syncDebugInfo.localRecordsCount ?? getLocalRecordCount()} / {syncDebugInfo.remoteRecordsCount || 0}</p><p><strong>Last Merge:</strong> {syncDebugInfo.lastMergeTime ? new Date(syncDebugInfo.lastMergeTime).toLocaleString() : '-'}</p><p><strong>Last UI Refresh:</strong> {syncDebugInfo.lastUiRefreshTime ? new Date(syncDebugInfo.lastUiRefreshTime).toLocaleString() : '-'}</p></div>{(cloudError||syncDebugInfo.lastError)&&<p className="mt-2 text-red-700 break-words">{cloudError||syncDebugInfo.lastError}</p>}</div></div>}
                  {settingsSubTab==='recycle'&&<div className="bg-white border rounded-xl p-6"><div className="flex flex-col sm:flex-row justify-between gap-3 mb-4"><div><h3 className="font-black text-lg">Recycle Bin</h3><p className="text-xs text-slate-500">Soft-deleted records yahan restore ya Admin permanent delete kar sakta hai.</p></div><button onClick={runAutoCleanRecycleBin} className="bg-slate-900 text-white px-4 py-2 rounded-lg text-xs font-black">Auto Clean 30+ Days</button></div><div className="overflow-x-auto border rounded-xl max-h-[520px]"><table className={`w-full text-xs ${compactTables?'neer-compact-table':''}`}><thead className="bg-slate-50"><tr>{['Deleted At','Type','Record','Deleted By','Actions'].map(label=><th key={label} className="p-3 text-left">{label}</th>)}</tr></thead><tbody>{recycleBin.slice().reverse().map(item=><tr key={item.id} className="border-t"><td className="p-3">{item.date}<span className="block text-[9px] text-slate-400">{item.time}</span></td><td className="p-3"><span className="bg-amber-50 text-amber-700 px-2 py-1 rounded-full text-[9px] font-black">{item.recordType}</span></td><td className="p-3 font-black">{item.label}</td><td className="p-3">{item.deletedBy}</td><td className="p-3"><div className="flex gap-2"><button onClick={()=>restoreRecycleItem(item)} className="bg-emerald-600 text-white px-3 py-1 rounded text-[10px] font-black">Restore</button><button onClick={()=>permanentlyDeleteRecycleItem(item)} className="bg-red-50 text-red-700 border px-3 py-1 rounded text-[10px] font-black">Permanent Delete</button></div></td></tr>)}{recycleBin.length===0&&<tr><td colSpan="5" className="py-12 text-center text-slate-400">Recycle Bin is empty.</td></tr>}</tbody></table></div></div>}
                  {settingsSubTab==='notifications'&&<div className="bg-white border rounded-xl p-6"><div className="flex flex-col sm:flex-row justify-between gap-3 mb-4"><div><h3 className="font-black text-lg">Notification Center</h3><p className="text-xs text-slate-500">Low stock, pending payments, device, backup aur sync alerts.</p></div><div className="flex gap-2"><button onClick={()=>setNotifications(prev=>prev.map(item=>({...item,read:true,updatedAt:new Date().toISOString()})))} className="bg-sky-600 text-white px-4 py-2 rounded-lg text-xs font-black">Mark Read</button><button onClick={()=>setNotifications([])} className="bg-slate-200 text-slate-700 px-4 py-2 rounded-lg text-xs font-black">Clear</button></div></div><div className="space-y-2">{professionalAlerts.map(alert=><div key={alert.id} className="border rounded-xl p-3 text-xs bg-amber-50 border-amber-100"><div className="flex justify-between gap-3"><strong><i className={`fa-solid ${alert.icon} mr-2`}></i>{alert.title}</strong><span className="text-amber-600 font-black">LIVE</span></div><p className="text-slate-600 mt-1">{alert.message}</p></div>)}{notifications.slice().reverse().map(note=><div key={note.id} className={`border rounded-xl p-3 text-xs ${note.read?'bg-white':'bg-sky-50 border-sky-100'}`}><div className="flex justify-between gap-3"><strong>{note.title}</strong><span className="text-slate-400">{note.date} {note.time}</span></div><p className="text-slate-500 mt-1">{note.message}</p></div>)}{notifications.length===0&&professionalAlerts.length===0&&<p className="text-center py-12 text-slate-400 text-xs">No notifications yet.</p>}</div></div>}
                  {settingsSubTab==='categories'&&<div className="bg-white border rounded-xl p-6"><h3 className="font-black text-lg">Dynamic Lists & Categories</h3><p className="text-xs text-slate-500 mt-1">Har line ek category/route hai. Existing data preserve rahega.</p><div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">{[['productCategories','Product Categories'],['customerCategories','Customer Categories'],['storeCategories','Store / Raw Material Categories'],['expenseCategories','Expense Categories'],['routeNames','Route Names']].map(row=><div key={row[0]}><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">{row[1]}</label><textarea value={(categorySettings?.[row[0]]||DEFAULT_CATEGORY_SETTINGS[row[0]]||[]).join('\n')} onChange={e=>updateCategoryList(row[0],e.target.value)} className="w-full border rounded-lg px-3 py-2 text-xs min-h-[120px] font-mono"/></div>)}</div></div>}
                  {settingsSubTab==='store-settings'&&<div className="bg-white border rounded-xl p-6"><h3 className="font-black text-lg">Store Inventory Settings</h3><p className="text-xs text-slate-500 mt-2">Raw-material store is separate from finished-product inventory. Low-stock levels are maintained item-by-item.</p><button onClick={()=>openPermittedTab('store')} className="mt-4 bg-sky-600 text-white px-4 py-2 rounded-lg text-xs font-black">Open Store Item Register</button></div>}
                  {settingsSubTab==='theme'&&<div className="bg-white border rounded-xl p-6"><h3 className="font-black text-lg">Theme Preference</h3><p className="text-xs text-slate-500 mt-1">Choose one of 7 lightweight themes. Layout and business screens remain unchanged.</p><div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">{[
                    ['Light','fa-sun','#20b2aa'],['Dark','fa-moon','#142827'],['Auto','fa-circle-half-stroke','#64748b'],['Ocean','fa-water','#0284c7'],['Emerald','fa-leaf','#10b981'],['Purple','fa-gem','#8b5cf6'],['Sunset','fa-sun','#f97316']
                  ].map(theme=><button key={theme[0]} type="button" onClick={()=>setThemePreference(theme[0])} className={`px-4 py-3 rounded-xl text-xs font-black border text-left ${themePreference===theme[0]?'text-white border-transparent shadow-md':'bg-white text-slate-700 border-slate-200'}`} style={themePreference===theme[0]?{background:theme[2]}:{}}><span className="w-7 h-7 rounded-lg inline-grid place-items-center mr-2 text-white" style={{background:theme[2]}}><i className={`fa-solid ${theme[1]}`}></i></span>{theme[0]}</button>)}</div><div className="mt-5 flex items-center gap-4"><span className="w-12 h-12 rounded-xl border shadow-sm" style={{background:'var(--neer-primary)'}}></span><div><p className="font-black">{themePreference} Theme</p><p className="text-xs text-slate-400">Simple to Use. Powerful to Manage.</p></div></div></div>}
                  {settingsSubTab==='activity'&&<div className="bg-white border rounded-xl p-6"><div className="flex flex-col sm:flex-row justify-between gap-3 mb-4"><div><h3 className="font-black text-lg">Activity / Audit Log</h3><p className="text-xs text-slate-400">User, action, module, time and device history.</p></div><input value={activitySearch} onChange={e=>setActivitySearch(e.target.value)} placeholder="Search user, action, module..." className="border rounded-lg px-3 py-2 text-xs min-w-[260px]"/></div><div className="overflow-x-auto max-h-[520px] border rounded-lg"><table className={`w-full text-xs ${compactTables?'neer-compact-table':''}`}><thead className="bg-slate-50"><tr>{['Date / Time','User','Action','Module','Details','Device'].map(label=><th key={label} className="p-3 text-left">{label}</th>)}</tr></thead><tbody>{activityLogs.filter(log=>!activitySearch||[log.user,log.action,log.module,log.detail].some(value=>String(value||'').toLowerCase().includes(activitySearch.toLowerCase()))).slice().reverse().map(log=><tr key={log.id} className="border-t"><td className="p-3">{log.date}<span className="block text-[9px] text-slate-400">{log.time}</span></td><td className="p-3 font-black">{log.user}</td><td className="p-3">{log.action}</td><td className="p-3"><span className="bg-sky-50 text-sky-700 px-2 py-1 rounded-full text-[9px] font-black">{log.module}</span></td><td className="p-3">{log.detail}</td><td className="p-3 font-mono text-[9px]">{String(log.deviceId||'').slice(-12)}</td></tr>)}{activityLogs.length===0&&<tr><td colSpan="6" className="py-12 text-center text-slate-400">No record found</td></tr>}</tbody></table></div></div>}

                  {settingsSubTab==='backup-control'&&(
                    <div className="bg-white border rounded-xl p-4 md:p-6">
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3"><div><h3 className="font-black text-lg">Backup & Restore · {APP_VERSION}</h3><p className="text-xs text-slate-500 mt-1">Saara data aur settings ek ZIP file mein mehfooz hote hain. Isi file se kisi bhi PC par data wapas laya ja sakta hai.</p></div><span className="px-3 py-2 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-100 text-[10px] font-black">Current Version {APP_VERSION}</span></div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
                        <div className="border rounded-xl p-4 bg-slate-50"><p className="text-[9px] uppercase text-slate-400 font-black">Last Backup</p><p className="font-black mt-1 text-sm">{lastBackupAt?new Date(lastBackupAt).toLocaleString():'No backup recorded'}</p></div>
                        <div className="border rounded-xl p-4 bg-slate-50"><p className="text-[9px] uppercase text-slate-400 font-black">Offline Database</p><p className="font-black mt-1 text-sm">Active and preserved</p></div>
                        <div className="border rounded-xl p-4 bg-slate-50"><p className="text-[9px] uppercase text-slate-400 font-black">Auto Daily Backup</p><p className="font-black mt-1 text-sm text-emerald-700">{window.zahiNative ? 'On · rozana + band karte waqt' : 'Sirf Windows app mein'}</p></div>
                      </div>
                      <div className="flex flex-wrap gap-3 mt-4">
                        <button type="button" onClick={()=>handleExportBackup('FullBackup')} className="bg-sky-600 text-white px-5 py-2.5 rounded-lg text-xs font-black"><i className="fa-solid fa-download mr-1"></i>Backup Save Karo (USB / D drive)</button>
                                                <label className="bg-emerald-600 text-white px-5 py-2.5 rounded-lg text-xs font-black cursor-pointer"><i className="fa-solid fa-rotate-left mr-1"></i>Restore Backup (purana M&amp;U backup bhi)<input type="file" accept=".json,.zip,application/zip" onChange={handleImportBackup} className="hidden"/></label>
                      </div>
                      {window.zahiNative && <div className="mt-5 border border-emerald-200 bg-emerald-50/60 rounded-xl p-4">
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3"><div><h4 className="font-black text-sm text-emerald-800"><i className="fa-solid fa-shield-halved mr-2"></i>Auto Daily Backup (Offline)</h4><p className="text-[11px] text-emerald-900/80 mt-1">Har roz khud backup banta hai, aur software band karte waqt aaj ka backup update ho jata hai. Aakhri 30 din ke backup rakhe jate hain.</p></div>
                        <div className="flex flex-wrap gap-2"><button type="button" onClick={async()=>{const r=await runZahiAutoBackup(true);refreshZahiBackupInfo();triggerToast(r?.ok?'Aaj ka backup update ho gaya.':`Backup nahi hua: ${r?.error||''}`, r?.ok?'success':'error');}} className="bg-emerald-600 text-white px-4 py-2 rounded-lg text-xs font-black"><i className="fa-solid fa-floppy-disk mr-1"></i>Abhi Backup Lo</button><button type="button" onClick={()=>window.zahiNative.openBackupFolder()} className="bg-white border border-emerald-300 text-emerald-800 px-4 py-2 rounded-lg text-xs font-black"><i className="fa-solid fa-folder-open mr-1"></i>Folder Kholo</button>{isAdminSession&&<button type="button" onClick={async()=>{const r=await window.zahiNative.chooseBackupFolder();if(r?.ok){refreshZahiBackupInfo();triggerToast('Backup folder badal gaya.','success');}}} className="bg-white border border-emerald-300 text-emerald-800 px-4 py-2 rounded-lg text-xs font-black"><i className="fa-solid fa-folder-tree mr-1"></i>Folder Badlo</button>}</div></div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3 text-[11px]"><div className="bg-white border rounded-lg p-3"><p className="text-[9px] uppercase text-slate-400 font-black">Backup Folder</p><p className="font-bold break-all mt-1">{zahiBackupInfo?.backupDir || '...'}</p></div><div className="bg-white border rounded-lg p-3"><p className="text-[9px] uppercase text-slate-400 font-black">Data Folder</p><p className="font-bold break-all mt-1">{zahiBackupInfo?.dataDir || '...'}</p></div></div>
                        {Array.isArray(zahiBackupInfo?.files) && zahiBackupInfo.files.length > 0 && <div className="mt-3 bg-white border rounded-lg p-3"><p className="text-[9px] uppercase text-slate-400 font-black mb-2">Aakhri Backups ({zahiBackupInfo.total || zahiBackupInfo.files.length})</p><div className="space-y-1">{zahiBackupInfo.files.slice(0,7).map(file=><div key={file.name} className="flex justify-between gap-3 text-[11px]"><span className="font-bold truncate">{file.name}</span><span className="text-slate-500 shrink-0">{new Date(file.mtime).toLocaleString()} · {(file.size/1024).toFixed(0)} KB</span></div>)}</div></div>}
                      </div>}
                      <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-3 mt-4">Restore remains backward compatible with earlier JSON backups and current ZIP backups. Existing backups are never removed automatically.</p>
                    </div>
                  )}

                  {settingsSubTab==='device-control'&&(
                    <div className="bg-white border rounded-xl p-4 md:p-6 min-w-0">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
                        <div>
                          <h3 className="font-black text-lg">Advanced Device Management</h3>
                          <p className="text-xs text-slate-500 mt-1">One Master device only. Approval, role, session and sync controls are shared across every online device.</p>
                        </div>
                        <div className="flex flex-wrap gap-2 items-center">
                          <span className="bg-sky-50 text-sky-700 border border-sky-100 px-3 py-2 rounded-lg text-[10px] font-black">Current: {currentDeviceId} · {currentDevice?getDeviceOnlineStatus(currentDevice):'Not Registered'}</span>
                          <button type="button" onClick={registerThisDevice} className="bg-sky-600 text-white px-4 py-2 rounded-lg text-[10px] font-black"><i className="fa-solid fa-computer mr-1"></i>Register This Device</button>
                        </div>
                      </div>
                      {currentDeviceBlockReason&&<div className="mb-4 rounded-xl border border-red-200 bg-red-50 text-red-700 p-3 text-xs font-bold"><i className="fa-solid fa-triangle-exclamation mr-2"></i>{currentDeviceBlockReason}</div>}
                      {deviceRegistrationOpen&&(
                        <div className="mb-4 rounded-xl border border-sky-200 bg-sky-50 p-4">
                          <div className="flex items-center justify-between gap-3"><div><h4 className="text-sm font-black text-slate-800">Register This Device</h4><p className="text-[10px] text-slate-500 mt-1">The first active device becomes Master. Later devices remain Pending Worker until approved.</p></div><button type="button" onClick={()=>setDeviceRegistrationOpen(false)} className="w-9 h-9 rounded-lg bg-white border text-slate-500"><i className="fa-solid fa-xmark"></i></button></div>
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3">
                            <div><label className="block text-[9px] font-black uppercase text-slate-500 mb-1">Device Name</label><input value={deviceRegistrationName} onChange={e=>setDeviceRegistrationName(e.target.value)} placeholder="Office PC / Rider Mobile" className="w-full border rounded-lg px-3 py-2 text-xs bg-white"/></div>
                            <div><label className="block text-[9px] font-black uppercase text-slate-500 mb-1">Device Type</label><select value={deviceRegistrationType} onChange={e=>setDeviceRegistrationType(e.target.value)} className="w-full border rounded-lg px-3 py-2 text-xs bg-white">{DEVICE_TYPES.map(type=><option key={type}>{type}</option>)}</select></div>
                            <div><label className="block text-[9px] font-black uppercase text-slate-500 mb-1">Requested Role</label><select value={deviceRegistrationRole} onChange={e=>setDeviceRegistrationRole(e.target.value)} className="w-full border rounded-lg px-3 py-2 text-xs bg-white">{DEVICE_ROLES.map(role=><option key={role}>{role}</option>)}</select></div>
                          </div>
                          <div className="flex justify-end gap-2 mt-3"><button type="button" onClick={()=>setDeviceRegistrationOpen(false)} className="px-4 py-2 rounded-lg bg-white border text-[10px] font-black text-slate-600">Cancel</button><button type="button" onClick={saveThisDeviceRegistration} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-[10px] font-black"><i className="fa-solid fa-floppy-disk mr-1"></i>Save / Register Device</button></div>
                        </div>
                      )}
                      <div className="overflow-x-auto border rounded-xl max-w-full">
                        <table className={`w-full text-[10px] neer-screen-table mobile-card-table has-action-column ${compactTables?'neer-compact-table':''}`}>
                          <thead className="bg-slate-50"><tr>{['Device','Type / Role','Approval','Online','Last Login User','Version','Registered / Approved','Last Sync','Actions'].map(label=><th key={label} className="p-3 text-left whitespace-nowrap">{label}</th>)}</tr></thead>
                          <tbody>{devices.filter(device=>device.deleted!==true).map(device=>{
                            const approvalText=device.approvalStatus || (device.approved===false?'Pending Approval':'Approved');
                            const master=device.role==='Master';
                            return <tr key={device.id} className="border-t">
                              <td data-label="Device" className="p-3 min-w-[180px]"><strong className="block text-slate-800">{device.name || 'Unnamed Device'}</strong><span className="block text-[8px] text-slate-400 font-mono break-all">{device.id}</span></td>
                              <td data-label="Type / Role" className="p-3"><span className="block">{device.type || 'Other'}</span><strong className={master?'text-emerald-700':'text-slate-700'}>{device.role || 'Worker'}</strong></td>
                              <td data-label="Approval" className="p-3"><span className={`px-2 py-1 rounded-full text-[8px] font-black ${approvalText==='Approved'?'bg-emerald-50 text-emerald-700':approvalText==='Pending Approval'?'bg-amber-50 text-amber-700':'bg-red-50 text-red-700'}`}>{approvalText}</span></td>
                              <td data-label="Online" className="p-3"><span className={`px-2 py-1 rounded-full text-[8px] font-black ${getDeviceOnlineStatus(device)==='Online'?'bg-emerald-50 text-emerald-700':'bg-slate-100 text-slate-600'}`}>{getDeviceOnlineStatus(device)}</span></td>
                              <td data-label="Last Login User" className="p-3">{device.lastLoginUser || device.currentUser || 'Not logged in'}</td>
                              <td data-label="Version" className="p-3 font-mono">{device.appVersion || device.version || APP_VERSION}</td>
                              <td data-label="Registered / Approved" className="p-3"><span className="block">{device.registeredAt?new Date(device.registeredAt).toLocaleString():'Legacy device'}</span><span className="block text-[8px] text-slate-400 mt-1">{device.approvedBy?`${device.approvedBy} · ${device.approvedAt?new Date(device.approvedAt).toLocaleString():''}`:'Not approved yet'}</span></td>
                              <td data-label="Last Sync" className="p-3">{device.lastSync?new Date(device.lastSync).toLocaleString():'Not synced'}</td>
                              <td data-label="Actions" className="p-3"><div className="flex flex-wrap gap-1 min-w-[230px]">
                                <button type="button" disabled={!canManageDevices} onClick={()=>editDeviceDetails(device)} className="bg-sky-50 text-sky-700 border px-2 py-1 rounded font-black disabled:opacity-40">Edit</button>
                                {approvalText!=='Approved'&&<button type="button" disabled={!canManageDevices} onClick={()=>setDeviceApproval(device.id,true)} className="bg-emerald-50 text-emerald-700 border px-2 py-1 rounded font-black disabled:opacity-40">Approve</button>}
                                {!master&&<button type="button" disabled={!canManageDevices} onClick={()=>setDeviceApproval(device.id,false)} className="bg-rose-50 text-rose-700 border px-2 py-1 rounded font-black disabled:opacity-40">Reject</button>}
                                {!master&&<button type="button" disabled={!canManageDevices} onClick={()=>setDeviceDisabled(device,!device.disabled)} className="bg-amber-50 text-amber-700 border px-2 py-1 rounded font-black disabled:opacity-40">{device.disabled?'Enable':'Disable'}</button>}
                                <button type="button" disabled={!canManageDevices} onClick={()=>resetDeviceSession(device)} className="bg-slate-100 text-slate-700 border px-2 py-1 rounded font-black disabled:opacity-40">Reset Session</button>
                                <button type="button" disabled={!canManageDevices} onClick={()=>forceLogoutDevice(device)} className="bg-violet-50 text-violet-700 border px-2 py-1 rounded font-black disabled:opacity-40">Force Logout</button>
                                {!master&&<button type="button" disabled={!canManageDevices} onClick={()=>transferMasterDevice(device.id)} className="bg-amber-100 text-amber-800 border px-2 py-1 rounded font-black disabled:opacity-40">Transfer Master</button>}
                                {!master&&<button type="button" disabled={!canManageDevices} onClick={()=>removeDevice(device,false)} className="bg-orange-50 text-orange-700 border px-2 py-1 rounded font-black disabled:opacity-40">Remove</button>}
                                {!master&&<button type="button" disabled={!canManageDevices} onClick={()=>removeDevice(device,true)} className="bg-red-50 text-red-700 border px-2 py-1 rounded font-black disabled:opacity-40">Delete</button>}
                              </div></td>
                            </tr>})}{devices.filter(device=>device.deleted!==true).length===0&&<tr><td colSpan="9" className="py-10 text-center text-slate-400">Click Register This Device to add the first device.</td></tr>}</tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  <div className={`${settingsSubTab==='staff-permissions'?'block':'hidden'} bg-white rounded-2xl p-6 border border-sky-200 shadow-sm`}>
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b pb-4 mb-5">
                      <div>
                        <h3 className="text-base font-extrabold text-slate-800"><i className="fa-solid fa-motorcycle text-sky-600 mr-2"></i>Rider Registry</h3>
                        <p className="text-xs text-slate-400 mt-1">Create delivery riders here. Deactivate old riders instead of deleting their history.</p>
                      </div>
                      <span className="bg-sky-100 text-sky-800 px-3 py-1.5 rounded-full text-[10px] font-black">{activeRiders.length} ACTIVE RIDERS</span>
                    </div>
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                      <form onSubmit={handleRegisterRider} className="space-y-3 bg-slate-50 border rounded-xl p-4">
                        <div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Rider Full Name *</label><input value={riderName} onChange={e => setRiderName(e.target.value)} className="w-full px-3 py-2 border rounded-lg bg-white text-sm" required /></div>
                        <div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Mobile Number</label><input value={riderPhone} onChange={e => setRiderPhone(e.target.value)} className="w-full px-3 py-2 border rounded-lg bg-white text-sm" /></div>
                        <div><label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Address</label><input value={riderVehicle} onChange={e => setRiderVehicle(e.target.value)} placeholder="Rider address" className="w-full px-3 py-2 border rounded-lg bg-white text-sm" /></div>
                        <button type="submit" className="w-full bg-sky-600 hover:bg-sky-700 text-white py-2.5 rounded-lg text-xs font-bold"><i className={`fa-solid ${editingRiderId?'fa-floppy-disk':'fa-plus'} mr-1`}></i>{editingRiderId?'Save Rider Changes':'Add Rider'}</button>
                        {editingRiderId&&<button type="button" onClick={handleCancelEditRider} className="w-full bg-slate-200 text-slate-700 py-2 rounded-lg text-xs font-bold">Cancel Edit</button>}
                      </form>
                      <div className="lg:col-span-2 overflow-x-auto border rounded-xl max-h-72">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-slate-50 border-b sticky top-0"><tr><th className="p-3">Rider</th><th className="p-3">Contact</th><th className="p-3">Address</th><th className="p-3 text-center">Status</th><th className="p-3 text-center">Actions</th></tr></thead>
                          <tbody>
                            {riders.filter(rider=>rider.deleted!==true).map(rider => <tr key={rider.id} className="border-b"><td className="p-3 font-extrabold text-slate-800">{rider.name}<span className="block text-[9px] text-slate-400">{rider.phone || "No mobile"}</span></td><td className="p-3">{rider.phone || '-'}</td><td className="p-3 font-bold">{rider.vehicle || '-'}</td><td className="p-3 text-center"><button onClick={() => handleToggleRider(rider.id)} className={`px-3 py-1.5 rounded-full text-[9px] font-black ${rider.active !== false ? 'bg-sky-100 text-sky-800' : 'bg-slate-200 text-slate-600'}`}>{rider.active !== false ? 'ACTIVE' : 'INACTIVE'}</button></td><td className="p-3"><div className="flex justify-center gap-1"><button type="button" onClick={()=>handleStartEditRider(rider)} className="bg-sky-50 text-sky-700 border px-2 py-1 rounded text-[9px] font-black">Edit</button><button type="button" onClick={()=>handleDeleteRider(rider)} className="bg-red-50 text-red-700 border px-2 py-1 rounded text-[9px] font-black">Delete</button></div></td></tr>)}
                            {riders.filter(rider=>rider.deleted!==true).length === 0 && <tr><td colSpan="5" className="text-center py-10 text-slate-400">No riders registered yet.</td></tr>}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                  <div className={`${settingsSubTab==='staff-permissions'?'grid':'hidden'} grid-cols-1 lg:grid-cols-3 gap-6`}>
                    <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm h-fit">
                      <h3 className="text-base font-bold text-slate-800 mb-4 border-b pb-3 font-semibold">{editingStaffId?'Edit Staff User':'Create Staff User & Permissions'}</h3>
                      <form onSubmit={handleRegisterStaff} className="space-y-4 font-semibold">
                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1 font-semibold">Email (cloud login) *</label>
                          <input type="text" inputMode="email" value={staffUser} onChange={e => setStaffUser(e.target.value)} placeholder="rider@gmail.com" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white" required />
                          <p className="text-[10px] text-slate-400 mt-1">Email do to user mobile aur PC dono pe login kar sakega. Bina @ ke sirf offline username banega.</p>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1 font-semibold">Password {editingStaffId && String(staffUser).includes('@') ? '(email user — khali chhor dein)' : '*'}</label>
                          {editingStaffId && String(staffUser).includes('@') ? <button type="button" onClick={() => handlePasswordResetEmail(staffUser)} className="w-full px-3 py-2 border border-sky-200 bg-sky-50 text-sky-700 rounded-lg text-xs font-black"><i className="fa-solid fa-envelope mr-1"></i>Password badalne ki email bhejein</button> : <input type="password" value={staffPass} onChange={e => setStaffPass(e.target.value)} placeholder="Kam az kam 6 huroof" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white" required />}
                        </div>
                        <div className="grid grid-cols-2 gap-2"><select value={staffRole} onChange={e=>setStaffRole(e.target.value)} className="border rounded-lg px-3 py-2 text-xs bg-white"><option>Staff</option><option>Manager</option><option>Counter</option>{(isMasterSession || staffRole === 'Admin') && <option>Admin</option>}</select><label className="flex items-center gap-2 border rounded-lg px-3 py-2 text-xs"><input type="checkbox" checked={staffEnabled} onChange={e=>setStaffEnabled(e.target.checked)} disabled={staffRole==='Admin'}/> Enabled</label></div>
                        {staffRole!=='Admin'&&<div><p className="text-[10px] uppercase font-black text-slate-500 mb-2">Module & Action Permissions</p><div className="grid grid-cols-2 gap-2 max-h-64 overflow-y-auto border rounded-xl p-3 bg-slate-50">{STAFF_PERMISSION_OPTIONS.map(option=><label key={option[0]} className="flex items-start gap-2 text-[10px] font-bold"><input type="checkbox" checked={staffPermissions.includes(option[0])} onChange={()=>toggleStaffPermission(option[0])}/><span>{option[1]}</span></label>)}</div></div>}
                        <div><p className="text-[10px] uppercase font-black text-slate-500 mb-1"><i className="fa-solid fa-mobile-screen-button mr-1"></i>Mobile pe kaun si screens dikhein</p><p className="text-[10px] text-slate-400 mb-2">Kuch tick na karein to jin ki permission hai wo sab dikhengi.</p><div className="grid grid-cols-2 gap-1.5 border rounded-xl p-3 bg-sky-50/50">{PRIMARY_NAV_ITEMS.map(item => <label key={`ms-${item.id}`} className="flex items-center gap-2 text-[11px] font-bold"><input type="checkbox" checked={staffMobileScreens.includes(item.id)} onChange={() => setStaffMobileScreens(prev => prev.includes(item.id) ? prev.filter(x => x !== item.id) : [...prev, item.id])} /><i className={`fa-solid ${item.icon} text-sky-600 w-4`}></i>{item.label}</label>)}</div></div>
                        <div className="flex gap-2"><button type="submit" disabled={staffBusy} className="flex-1 bg-slate-900 hover:bg-slate-800 text-white font-bold py-2.5 rounded-lg transition text-sm"><i className={`fa-solid ${editingStaffId?'fa-floppy-disk':'fa-plus'} text-xs mr-1`}></i>{editingStaffId?'Save User Changes':'Create Staff User'}</button>{editingStaffId&&<button type="button" onClick={cancelEditStaff} className="px-4 bg-slate-200 rounded-lg text-xs font-bold">Cancel</button>}</div>
                      </form>
                    </div>

                    <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm lg:col-span-2">
                      <h3 className="text-base font-bold text-slate-800 mb-4 font-semibold">Authorized Users & Permission Control</h3>
                      <div className="overflow-x-auto border border-slate-200 rounded-lg font-semibold">
                        <table className="w-full text-sm text-left text-slate-600 border-collapse">
                          <thead className="bg-slate-50 text-xs text-slate-700 uppercase font-semibold border-b">
                            <tr>
                              <th className="px-4 py-3">Username ID</th>
                              <th className="px-4 py-3 font-semibold">Permission Role</th>
                              <th className="px-4 py-3">Permissions</th>
                              <th className="px-4 py-3 text-center">Status / Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {staff.filter(s=>s.deleted!==true && (!s.master || isMasterSession)).map(s => (
                              <tr key={s.id} className="border-b hover:bg-slate-50 text-xs font-semibold">
                                <td className="px-4 py-3 font-bold text-slate-800">{s.user}</td>
                                <td className="px-4 py-3 font-bold text-sky-800">{s.master ? <span className="inline-flex items-center gap-1 text-amber-700"><i className="fa-solid fa-crown"></i>Master Admin</span> : s.role}</td>
                                <td className="px-4 py-3 text-[10px]">{s.role==='Admin'?'Full Access':`${Array.isArray(s.permissions)?s.permissions.length:0} allowed`}</td>
                                <td className="px-4 py-3"><div className="flex justify-center gap-2"><button onClick={()=>startEditStaff(s)} className="bg-sky-50 text-sky-700 border px-3 py-1.5 rounded text-[9px] font-black">Edit</button>{!s.master&&s.id!==currentUser?.id&&(s.role!=='Admin'||isMasterSession)&&<button onClick={()=>toggleStaffEnabled(s)} className={`border px-3 py-1.5 rounded text-[9px] font-black ${s.enabled===false?'bg-slate-100 text-slate-600':'bg-emerald-50 text-emerald-700'}`}>{s.enabled===false?'Disabled':'Enabled'}</button>}{!s.master&&s.id!==currentUser?.id&&(s.role!=='Admin'||isMasterSession)&&<button onClick={()=>handleDeleteStaff(s)} className="bg-red-50 text-red-700 border px-3 py-1.5 rounded text-[9px] font-black">Delete</button>}</div></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 13: DANGER ZONE CONTROLS */}
              {activeTab === 'danger-zone' && (hasPermission('edit-records') || hasPermission('delete-records')) && (
                <div className="space-y-6 animate-fadeIn font-semibold text-slate-700">
                  <div className="bg-sky-50 border border-sky-200 rounded-2xl p-6 text-sky-900 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                      <h3 className="text-lg font-bold flex items-center gap-2">
                        <i className="fa-solid fa-shield-halved text-sky-600"></i> Admin Control Panel
                      </h3>
                      <p className="text-xs text-sky-700 mt-1 max-w-2xl font-semibold">
                        Override order states, cancel verified recovery cash flows, modify customer counts, download backup rolls, or configure live Firebase database tunnels.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 border-b pb-3 font-semibold">
                    {[
                      { key: 'status-overrides', label: 'Order Status Modifier' },
                      { key: 'recovery-editor', label: 'Recovery Refund Ledger' },
                      { key: 'direct-balance', label: 'Direct Balance Overwrite' },
                      { key: 'reprint-invoice', label: 'Invoice Reprint Desk (POS-80)' },
                      { key: 'selective-delete', label: 'Date-wise Records' },
                      { key: 'system-backup', label: 'Cloud Mode & Backups' }
                    ].filter(tab => tab.key !== 'system-backup' || hasPermission('firebase-sync') || hasPermission('export')).filter(tab => !['status-overrides','recovery-editor','direct-balance','reprint-invoice'].includes(tab.key) || hasPermission('edit-records')).filter(tab => tab.key !== 'selective-delete' || hasPermission('delete-records') || hasPermission('edit-records')).map(tab => (
                      <button
                        key={tab.key}
                        onClick={() => setDangerSubTab(tab.key)}
                        className={`px-3 py-2 text-xs font-bold rounded-lg transition-all ${dangerSubTab === tab.key ? 'bg-sky-600 text-white shadow' : 'bg-white text-slate-600 border border-slate-200'}`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {dangerSubTab === 'status-overrides' && (
                    <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm space-y-4 animate-fadeIn font-semibold">
                      <h4 className="font-bold text-slate-800 text-sm">Force Update Order Status</h4>
                      <div className="overflow-x-auto border rounded-lg max-h-96">
                        <table className="w-full text-xs text-left text-slate-600 border-collapse">
                          <thead className="bg-slate-50 text-xs border-b sticky top-0 font-bold">
                            <tr>
                              <th className="p-3">Order ID</th>
                              <th className="p-3 font-semibold">Customer</th>
                              <th className="p-3 font-semibold">Date</th>
                              <th className="p-3 font-semibold">Current State</th>
                              <th className="p-3 text-center">Override Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {[...orders, ...archivedOrders].filter(o => o.status !== 'Pending').map(o => (
                              <tr key={o.id} className="border-b hover:bg-slate-50 text-xs font-semibold">
                                <td className="p-3 font-mono text-slate-400 font-bold">{o.id}</td>
                                <td className="p-3 font-bold text-slate-800">{o.customerName}</td>
                                <td className="p-3 text-slate-500">{o.date}</td>
                                <td className="p-3"><span className="px-2 py-0.5 rounded bg-slate-100 font-bold">{o.status} ({o.paymentStatus})</span></td>
                                <td className="p-3 text-center flex gap-1 justify-center">
                                  <button onClick={() => handleAdminUpdateOrderStatus(o.id, 'Delivered', 'Received')} className="bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 px-2.5 py-1 rounded text-[10px] font-bold">Set Cash</button>
                                  <button onClick={() => handleAdminUpdateOrderStatus(o.id, 'Delivered', 'Pending')} className="bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 px-2.5 py-1 rounded text-[10px] font-bold">Set Udhaar</button>
                                  <button onClick={() => handleAdminUpdateOrderStatus(o.id, 'Cancelled', 'Cancelled')} className="bg-slate-700 hover:bg-slate-800 text-white px-2.5 py-1 rounded text-[10px] font-bold">Cancel</button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {dangerSubTab === 'recovery-editor' && (
                    <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm space-y-4 animate-fadeIn font-semibold">
                      <h4 className="font-bold text-slate-800 text-sm">Recovery Payments Log & Refund Rollback</h4>
                      <div className="overflow-x-auto border rounded-lg max-h-96">
                        <table className="w-full text-xs text-left text-slate-600 border-collapse">
                          <thead className="bg-slate-50 text-xs border-b font-bold">
                            <tr>
                              <th className="p-3">Ref ID</th>
                              <th className="p-3 font-semibold">Customer</th>
                              <th className="p-3 font-semibold">Collected Date</th>
                              <th className="p-3 text-right font-semibold">Amount (Rs.)</th>
                              <th className="p-3 font-semibold">Payment Method</th>
                              <th className="p-3 font-semibold">Received By</th>
                              <th className="p-3 text-center">Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {payments.map(p => (
                              <tr key={p.id} className="border-b hover:bg-slate-50 text-xs">
                                <td className="p-3 font-mono text-slate-400 font-bold">{p.id}</td>
                                <td className="p-3 font-bold text-slate-800">{p.customerName}</td>
                                <td className="p-3 text-slate-500">{p.date}</td>
                                <td className="p-3 text-right font-bold text-emerald-700">Rs. {(Number(p.amount) || 0).toLocaleString()}</td>
                                <td className="p-3 min-w-[145px]">
                                  <select value={p.collectionMode || (p.riderId ? 'Rider Cash' : 'Counter Cash')} onChange={e => handleAdminPaymentModeChange(p.id, e.target.value)} className="w-full border rounded-lg px-2 py-1.5 text-[10px] font-bold bg-white">
                                    <option value="Counter Cash">Counter Cash</option>
                                    <option value="Rider Cash">Rider Cash</option>
                                    <option value="Online">Online Payment</option>
                                  </select>
                                </td>
                                <td className="p-3 min-w-[150px]">
                                  {(p.collectionMode === 'Rider Cash' || p.riderId) ? <select value={p.riderId || ''} onChange={e => handleAdminPaymentRiderChange(p.id, e.target.value)} className="w-full border rounded-lg px-2 py-1.5 text-[10px] font-bold bg-white"><option value="">-- Select Rider --</option>{riders.filter(rider=>rider.deleted!==true).map(rider => <option key={rider.id} value={rider.id}>{rider.name}</option>)}</select> : <span className="text-[10px] font-bold text-slate-600">{p.collectionMode === 'Online' ? 'Online Account' : `Counter  -  ${p.staff || 'Admin'}`}</span>}
                                </td>
                                <td className="p-3 text-center">
                                  <button onClick={() => handleAdminDeletePayment(p.id)} className="bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 px-3 py-1 rounded text-[10px] font-bold">Wipe & Refund</button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {dangerSubTab === 'direct-balance' && (
                    <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm space-y-4 animate-fadeIn font-semibold">
                      <h4 className="font-bold text-slate-800 text-sm font-semibold">Direct Client Balance Overrides</h4>
                      <form onSubmit={handleDirectBalanceOverride} className="max-w-md space-y-4 border p-4 rounded-xl bg-slate-50">
                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1 font-semibold">Pick Customer *</label>
                          <select value={directOverrideCustId} onChange={e => {
                            setDirectOverrideCustId(e.target.value);
                            const target = customers.find(c => c.id === e.target.value);
                            if (target) {
                              setDirectOverrideCredit(target.creditBalance);
                              setDirectOverrideEmpties(target.emptyGallons);
                            }
                          }} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white font-semibold" required>
                            <option value="">-- Choose Grahak --</option>
                            {customers.map(c => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Dues Override (Rs.)</label>
                            <input type="number" min="0" value={directOverrideCredit} onChange={e => setDirectOverrideCredit(e.target.value)} className="w-full px-3 py-2 border rounded text-xs bg-white font-bold" />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Jars Outstanding</label>
                            <input type="number" min="0" value={directOverrideEmpties} onChange={e => setDirectOverrideEmpties(e.target.value)} className="w-full px-3 py-2 border rounded text-xs bg-white font-bold" />
                          </div>
                        </div>

                        <button type="submit" className="w-full bg-sky-600 hover:bg-sky-700 text-white font-bold py-2 rounded-lg text-xs font-semibold">Save Overwrite</button>
                      </form>
                    </div>
                  )}

                  {dangerSubTab === 'reprint-invoice' && (
                    <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm space-y-4 animate-fadeIn font-semibold">
                      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b pb-3">
                        <div>
                          <h4 className="font-bold text-slate-800 text-sm">Invoice Archive & Reprint Desk</h4>
                          <p className="text-xs text-slate-400">Search and reprint any historical receipt on POS-80 format</p>
                        </div>
                        <div className="relative w-full sm:w-64">
                          <i className="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-slate-400"></i>
                          <input 
                            type="text" 
                            placeholder="Search Invoice ID or Grahak..." 
                            value={reprintSearchQuery}
                            onChange={e => setReprintSearchQuery(e.target.value)}
                            className="w-full pl-9 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-slate-50 focus:bg-white focus:outline-none focus:border-sky-500 font-semibold"
                          />
                        </div>
                      </div>

                      <div className="overflow-x-auto border rounded-lg max-h-[350px]">
                        <table className="w-full text-xs text-left border-collapse font-semibold">
                          <thead className="bg-slate-50 text-slate-700 font-bold border-b sticky top-0">
                            <tr>
                              <th className="p-3">Invoice No</th>
                              <th className="p-3">Customer</th>
                              <th className="p-3">Date</th>
                              <th className="p-3 text-right">Invoice Value</th>
                              <th className="p-3 text-center">Receipt Type</th>
                              <th className="p-3 text-center">Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {allInvoicesFiltered.map(invoice => {
                              const product = products.find(p => p.id === invoice.product);
                              const singleVal = product ? product.retail * invoice.qty : 0;
                              const totalInvoiceValue = invoice.totalBill !== undefined ? invoice.totalBill : singleVal;
                              return (
                                <tr key={invoice.id} className="border-b hover:bg-slate-50 font-semibold text-slate-600 text-xs">
                                  <td className="p-3 font-mono text-sky-700 font-bold">{invoice.id}</td>
                                  <td className="p-3 font-extrabold text-slate-800">{invoice.customerName}</td>
                                  <td className="p-3">{invoice.date}</td>
                                  <td className="p-3 text-right font-black">Rs {totalInvoiceValue.toLocaleString()}</td>
                                  <td className="p-3 text-center">
                                    <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                                      invoice.paymentMethod === 'Online' || invoice.collectionMode === 'Online' ? 'bg-sky-100 text-sky-800' : invoice.paymentStatus === 'Received' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                    }`}>
                                      {invoice.paymentMethod === 'Online' || invoice.collectionMode === 'Online' ? 'Online' : invoice.paymentStatus === 'Received' ? 'Cash Spot' : 'Udhaar'}
                                    </span>
                                  </td>
                                  <td className="p-3 text-center">
                                    <div className="flex flex-wrap justify-center gap-1">
                                      <button onClick={() => viewInvoiceCopy(invoice)} className="bg-slate-100 text-slate-700 px-2 py-1 rounded text-[9px] font-black"><i className="fa-solid fa-eye mr-1"></i>View</button>
                                      <button onClick={() => reprintInvoiceCopy(invoice)} className="bg-sky-100 text-sky-800 px-2 py-1 rounded text-[9px] font-black"><i className="fa-solid fa-print mr-1"></i>Reprint</button>
                                      <button onClick={() => downloadInvoicePDF(invoice)} className="bg-emerald-100 text-emerald-800 px-2 py-1 rounded text-[9px] font-black"><i className="fa-solid fa-file-pdf mr-1"></i>PDF</button>
                                      <button onClick={() => openDuplicateInvoiceCopy(invoice)} className="bg-amber-100 text-amber-800 px-2 py-1 rounded text-[9px] font-black"><i className="fa-solid fa-copy mr-1"></i>Duplicate</button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                            {allInvoicesFiltered.length === 0 && (
                              <tr>
                                <td colSpan="6" className="text-center py-8 italic text-slate-400">No invoices archived yet.</td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {dangerSubTab === 'selective-delete' && (
                    <div className="bg-white rounded-2xl p-5 md:p-6 border border-slate-200 shadow-sm space-y-5 animate-fadeIn font-semibold">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b pb-4">
                        <div>
                          <h4 className="font-extrabold text-slate-800 text-base flex items-center gap-2"><i className="fa-solid fa-calendar-days text-sky-600"></i> Date-wise Records Manager</h4>
                          <p className="text-xs text-slate-500 mt-1">Choose a day, search its records, select only what you need, then delete safely.</p>
                        </div>
                        <button onClick={() => { setAdminRecordDate(getLocalISODate()); setAdminSelectedRecords({}); }} className="bg-sky-100 text-sky-800 px-4 py-2 rounded-lg text-xs font-bold border border-sky-200">
                          <i className="fa-solid fa-calendar-check mr-1"></i> Today
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
                        <DateNavigator value={adminRecordDate} onChange={value => { setAdminRecordDate(value); setAdminSelectedRecords({}); }} label="Select Day / Search Date" />
                        <div>
                          <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Record Type</label>
                          <select value={adminRecordType} onChange={e => { setAdminRecordType(e.target.value); setAdminSelectedRecords({}); }} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs font-bold focus:border-sky-500 outline-none">
                            {['All', 'Orders', 'Archived', 'Wholesale', 'Payments', 'Expenses', 'Fixed Expenses'].map(type => <option key={type}>{type}</option>)}
                          </select>
                        </div>
                        <div className="md:col-span-2">
                          <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Quick Search</label>
                          <div className="relative">
                            <i className="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-sky-600"></i>
                            <input type="text" value={adminRecordSearch} onChange={e => { setAdminRecordSearch(e.target.value); setAdminSelectedRecords({}); }} placeholder="Search ID, customer, category or notes..." className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg bg-white text-xs font-semibold focus:border-sky-500 outline-none" />
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-3">
                        <div className="border rounded-xl p-3 bg-white"><p className="text-[9px] uppercase text-slate-400 font-black">Found</p><p className="text-xl font-black text-sky-700">{adminDateRecords.length}</p></div>
                        <div className="border rounded-xl p-3 bg-white"><p className="text-[9px] uppercase text-slate-400 font-black">Selected</p><p className="text-xl font-black text-sky-700">{adminDateRecords.filter(r => adminSelectedRecords[r.key]).length}</p></div>
                        <div className="border rounded-xl p-3 bg-white"><p className="text-[9px] uppercase text-slate-400 font-black">Visible Value</p><p className="text-lg font-black text-slate-800">Rs. {adminDateRecords.reduce((sum, r) => sum + r.amount, 0).toLocaleString()}</p></div>
                      </div>

                      <div className="overflow-x-auto border border-slate-200 rounded-xl max-h-[420px]">
                        <table className="w-full text-xs text-left border-collapse">
                          <thead className="bg-slate-50 border-b sticky top-0 z-10">
                            <tr>
                              <th className="p-3 w-12 text-center">
                                <input type="checkbox" checked={adminDateRecords.length > 0 && adminDateRecords.every(r => adminSelectedRecords[r.key])} onChange={e => {
                                  const checked = e.target.checked;
                                  setAdminSelectedRecords(prev => {
                                    const next = { ...prev };
                                    adminDateRecords.forEach(record => { if (checked) next[record.key] = true; else delete next[record.key]; });
                                    return next;
                                  });
                                }} />
                              </th>
                              <th className="p-3">Type</th>
                              <th className="p-3">Record Details</th>
                              <th className="p-3 text-right">Amount</th>
                              <th className="p-3 text-center">Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {adminDateRecords.map(record => (
                              <tr key={record.key} className={`border-b hover:bg-slate-50 ${adminSelectedRecords[record.key] ? 'bg-sky-50' : 'bg-white'}`}>
                                <td className="p-3 text-center"><input type="checkbox" checked={!!adminSelectedRecords[record.key]} onChange={e => setAdminSelectedRecords(prev => ({ ...prev, [record.key]: e.target.checked }))} /></td>
                                <td className="p-3"><span className="inline-block bg-sky-100 text-sky-800 border border-sky-200 px-2 py-1 rounded-full text-[9px] font-black uppercase">{record.group}</span></td>
                                <td className="p-3"><div className="font-extrabold text-slate-800">{record.title}</div><div className="text-[10px] text-slate-400 mt-0.5 font-mono">{record.id}  -  {record.detail}</div></td>
                                <td className="p-3 text-right font-black text-slate-700">{record.amount > 0 ? `Rs. ${record.amount.toLocaleString()}` : '-'}</td>
                                <td className="p-3 text-center"><div className="flex justify-center gap-1">{hasPermission('edit-records')&&<button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); openAdminEditModal(record); }} className="bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 px-3 py-1.5 rounded-lg text-[10px] font-black relative z-10"><i className="fa-solid fa-pen mr-1"></i>Edit</button>}{hasPermission('delete-records')&&<button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); handleAdminDeleteRecord(record); }} className="bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 px-3 py-1.5 rounded-lg text-[10px] font-black relative z-10"><i className="fa-solid fa-trash-can mr-1"></i>Delete</button>}</div></td>
                              </tr>
                            ))}
                            {adminDateRecords.length === 0 && <tr><td colSpan="5" className="py-12 text-center text-slate-400"><i className="fa-regular fa-calendar-xmark text-2xl mb-2 block"></i>No records found for this date and filter.</td></tr>}
                          </tbody>
                        </table>
                      </div>

                      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-slate-50 border rounded-xl p-4">
                        <p className="text-[11px] text-slate-500"><i className="fa-solid fa-circle-info text-sky-600 mr-1"></i>Payment deletion automatically restores that customer's outstanding dues.</p>
                        {hasPermission('delete-records')&&<button onClick={handleAdminBulkDeleteRecords} disabled={!adminDateRecords.some(r => adminSelectedRecords[r.key])} className="bg-red-600 hover:bg-red-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white px-5 py-2.5 rounded-lg text-xs font-bold shadow-sm whitespace-nowrap">
                          <i className="fa-solid fa-trash-can mr-1.5"></i> Delete Selected
                        </button>}
                      </div>
                    </div>
                  )}

                  {settlePaymentType !== 'Cancelled' && (
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Extra Old Dues / Recovery Collected</label>
                      <input type="number" min="0" max={customers.find(c => c.id === activeOrderToSettle?.customerId)?.creditBalance || 0} value={settlementRecoveryAmount} onChange={e => setSettlementRecoveryAmount(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-sm focus:outline-none font-bold" />
                      <p className="text-[9px] text-slate-400 mt-1">Current dues: Rs. {(customers.find(c => c.id === activeOrderToSettle?.customerId)?.creditBalance || 0).toLocaleString()}</p>
                    </div>
                  )}

                  {dangerSubTab === 'system-backup' && (
                    <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm space-y-6 animate-fadeIn font-semibold">
                      
                      {/* Firebase Configuration Block */}
                      <div className="border border-sky-100 bg-sky-50/50 p-5 rounded-2xl space-y-4">
                        <div className="flex items-center justify-between border-b pb-3 border-sky-100">
                          <div>
                            <h4 className="font-extrabold text-sky-900 text-sm flex items-center gap-2">
                              <i className="fa-solid fa-cloud-arrow-up text-sky-600 animate-pulse"></i> Cloud Online Synchronization (Firebase)
                            </h4>
                            <p className="text-slate-500 text-[11px] mt-0.5">Toggle live cloud replication using real-time Firestore database rules.</p>
                          </div>
                          
                          <div className="flex items-center gap-2">
                            <span className={`text-[10px] uppercase font-black px-2.5 py-1 rounded-full ${isCloudOnline ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}`}>
                              {isCloudOnline ? 'Cloud Mode : ON · Offline Mode : OFF' : 'Cloud Mode : OFF · Offline Mode : ON'}
                            </span>
                            <button
                              type="button"
                              onClick={handleToggleCloudOnline}
                              disabled={cloudBusy || currentUser?.role !== 'Admin'}
                              className={`px-4 py-1.5 rounded-lg text-xs font-bold transition shadow disabled:opacity-60 disabled:cursor-wait ${isCloudOnline ? 'bg-amber-600 text-white hover:bg-amber-700' : 'bg-sky-600 text-white hover:bg-sky-700'}`}
                            >
                              {cloudBusy ? 'Connecting...' : (isCloudOnline ? 'Turn Offline Mode ON' : 'Turn Cloud Mode ON')}
                            </button>
                            <button
                              type="button"
                              onClick={handleManualCloudSync}
                              disabled={cloudBusy}
                              className="px-4 py-1.5 rounded-lg text-xs font-bold transition shadow bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60"
                            >
                              <i className="fa-solid fa-rotate mr-1"></i> Sync Now
                            </button>
                          </div>
                        </div>
                        <div className={`rounded-xl border px-4 py-3 text-[11px] font-bold ${isCloudOnline ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-white border-slate-200 text-slate-600'}`}>
                          <div><i className="fa-solid fa-signal mr-1.5"></i>Status: {cloudStatus}</div>
                          <div className="mt-1"><i className="fa-regular fa-clock mr-1.5"></i>Last Sync Time: {cloudLastSync ? new Date(cloudLastSync).toLocaleString() : 'Not synced yet'}</div>
                          <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <span><i className="fa-solid fa-cloud-arrow-up mr-1.5"></i>Uploaded Count: {cloudUploadedCount.toLocaleString()}</span>
                            <span><i className="fa-solid fa-cloud-arrow-down mr-1.5"></i>Downloaded Count: {cloudDownloadedCount.toLocaleString()}</span>
                          </div>
                          <div className="mt-1 text-[10px] text-slate-500">Live sync listens to Customers, Orders, Wholesale, Inventory, Store Items, Suppliers, Purchases, Supplier Ledger, Permissions, Activity Logs, Recovery, Receipts, Expenses, Cash Sheet and Settings.</div>
                          {cloudError && <div className="mt-2 bg-red-50 border border-red-200 text-red-700 rounded-lg p-2 break-words"><i className="fa-solid fa-triangle-exclamation mr-1"></i>{cloudError}</div>}
                        </div>

                        <form onSubmit={handleSaveCloudSettings} className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          <div>
                            <label className="block text-[10px] font-black text-slate-500 uppercase mb-1 font-semibold">Firebase Project ID</label>
                            <input 
                              type="text" 
                              placeholder="Enter Firebase Project ID" 
                              value={fbProjectId} 
                              onChange={e => setFbProjectId(e.target.value)} 
                              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold focus:outline-none focus:border-sky-500 bg-white font-semibold" 
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-black text-slate-500 uppercase mb-1 font-semibold">Firebase API Key</label>
                            <input 
                              type="password" 
                              placeholder="Enter Firebase API Key" 
                              value={fbApiKey} 
                              onChange={e => setFbApiKey(e.target.value)} 
                              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold focus:outline-none focus:border-sky-500 bg-white font-semibold" 
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-black text-slate-500 uppercase mb-1 font-semibold">Auth Domain (Optional)</label>
                            <input 
                              type="text" 
                              placeholder="Enter Firebase Auth Domain" 
                              value={fbAuthDomain} 
                              onChange={e => setFbAuthDomain(e.target.value)} 
                              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold focus:outline-none focus:border-sky-500 bg-white font-semibold" 
                            />
                          </div>
                          
                          <div className="md:col-span-3 flex justify-end">
                            <button type="submit" className="bg-sky-100 hover:bg-sky-200 text-sky-800 font-extrabold px-5 py-2 rounded-lg text-xs transition flex items-center gap-1.5 shadow-sm">
                              <i className="fa-solid fa-floppy-disk"></i> Save Cloud Parameters
                            </button>
                          </div>
                        </form>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="border p-4 rounded-xl space-y-2">
                          <h4 className="font-bold text-slate-800 text-xs font-semibold">Export System Backup</h4>
                          <p className="text-slate-400 text-[11px]">Save a clean copy of your customers ledger rolls as a JSON document.</p>
                          <button onClick={handleExportBackup} className="bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold py-2 px-4 rounded-lg">Export DB</button>
                        </div>

                        <div className="border p-4 rounded-xl space-y-2">
                          <h4 className="font-bold text-slate-800 text-xs font-semibold">Import System Backup</h4>
                          <p className="text-slate-400 text-[11px]">Upload and sync database using backup JSON documents.</p>
                          <input type="file" onChange={handleImportBackup} className="text-xs" />
                        </div>
                      </div>

                      <div className="border-t pt-4">
                        <button onClick={handleFullDatabaseReset} className="bg-red-600 hover:bg-red-700 text-white text-xs font-bold py-2.5 px-5 rounded-lg">Full System Database Reset</button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {editCustomerModalOpen && activeCustomerToEdit && hasPermission('edit-records') && (
                <div className="fixed inset-0 bg-black/60 z-[150] flex items-center justify-center p-4">
                  <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-100 animate-fadeIn">
                    <div className="text-center mb-4">
                      <h3 className="text-lg font-bold text-slate-900">Edit Customer Profile</h3>
                    </div>
                    <form onSubmit={saveEditCustomer} className="space-y-4 text-xs font-semibold">
                      <div>
                        <label className="block text-xs font-bold text-slate-600 uppercase mb-1 font-semibold font-semibold">Customer Name</label>
                        <input type="text" value={editCustomerName} onChange={e => setEditCustomerName(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-semibold bg-white" required />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 uppercase mb-1 font-semibold">Phone Number</label>
                        <input type="text" value={editCustomerPhone} onChange={e => setEditCustomerPhone(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-semibold bg-white" required />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 uppercase mb-1 font-semibold">Address</label>
                        <input type="text" value={editCustomerAddress} onChange={e => setEditCustomerAddress(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-semibold bg-white font-semibold" required />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 uppercase mb-1 font-semibold">Route Area</label>
                        <input type="text" value={editCustomerArea} onChange={e => setEditCustomerArea(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-semibold bg-white font-semibold" required />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Outstanding Empty Jars Balance</label>
                        <input 
                          type="number" 
                          min="0"
                          value={editCustomerEmpties} 
                          onChange={e => setEditCustomerEmpties(Number(e.target.value))} 
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold bg-slate-50 focus:bg-white text-slate-800" 
                          required 
                        />
                      </div>
                      <div className="flex gap-3 justify-center">
                        <button type="button" onClick={() => setEditCustomerModalOpen(false)} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg transition">
                          Cancel
                        </button>
                        <button type="submit" className="px-5 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold rounded-lg shadow-md transition">
                          Save Changes
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}
            </div>

            <footer className="bg-white border-t border-slate-200 px-6 py-4 text-center text-xs text-slate-400 flex flex-col sm:flex-row sm:justify-between items-center gap-2 mt-auto font-bold">
              <span>{companySettings?.poweredBy || 'Powered by Zahi Apps'} · Version {APP_VERSION}</span>
              <span>Stable Local App Storage Active</span>
            </footer>
          </main>
        </div>
      );
    }

    const root = ReactDOM.createRoot(document.getElementById('root'));
    root.render(<AppErrorBoundary><App /></AppErrorBoundary>);
