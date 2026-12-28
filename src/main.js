import { supabase } from './config/supabaseClient.js';
import { initInactivityTimeout, logout } from './modules/auth.js';
import { exportToExcel } from './modules/exports.js';

const app = document.getElementById('app');

// ==========================================
// NOTIFICACIONES PUSH NATIVAS (VAPID)
// ==========================================
const VAPID_PUBLIC_KEY = 'BAjpiuJLauPHn0MY1cG4y4rWqcHHMrYrTE8e-Wa55DlogzQCwUROOaDnyByfnDCDrp_iJOBDwU-cqnsPAQSvSUk';

const urlBase64ToUint8Array = (base64String) => {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
};

const registerPushNotifications = async () => {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return alert('Tu navegador no soporta notificaciones push en segundo plano.');
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return alert('Debes permitir las notificaciones en tu celular o navegador.');
  }
  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
  });
  const json = sub.toJSON();
  const { error } = await supabase.from('push_subscriptions').upsert({
    usuario_id: state.user.id,
    endpoint: json.endpoint,
    p256dh: json.keys.p256dh,
    auth: json.keys.auth
  }, { onConflict: 'endpoint' });

  if (error) return alert('Error guardando suscripción: ' + error.message);
  showToast('Notificaciones activas', 'Ya te llegarán avisos aunque bloquees el celular.');
};

// ==========================================
// UTILIDADES GENERALES Y TOAST EN VIVO
// ==========================================
const renderBaguetteFooter = () => `
  <div style="margin-top:14px; text-align:center;">
    <a href="https://five-friends-web.vercel.app/" target="_blank" rel="noopener noreferrer" class="baguette-btn">
      🥖 Powered by Five Friends
    </a>
  </div>
`;

const showToast = (title, body, onClick = null) => {
  let wrap = document.getElementById('liveToastContainer');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'liveToastContainer';
    document.body.appendChild(wrap);
  }
  const el = document.createElement('div');
  el.className = 'live-toast';
  el.innerHTML = `<strong>${title}</strong><div style="margin-top:2px; font-size:12px;">${body}</div>`;
  if (onClick) {
    el.onclick = () => { onClick(); el.remove(); };
  }
  wrap.appendChild(el);
  if (navigator.vibrate) {
    try { navigator.vibrate(120); } catch (_) {}
  }
  setTimeout(() => { el.remove(); }, 5000);
};

// Indicador de conexión / Sin internet
const updateOnlineBanner = () => {
  let banner = document.getElementById('offlineBanner');
  if (!navigator.onLine) {
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'offlineBanner';
      banner.className = 'offline-banner';
      banner.textContent = 'Sin conexión a internet. Verifica tu señal antes de guardar cambios.';
      document.body.prepend(banner);
    }
  } else if (banner) {
    banner.remove();
  }
};
window.addEventListener('online', updateOnlineBanner);
window.addEventListener('offline', updateOnlineBanner);
updateOnlineBanner();

// Auditoría
const logAudit = async (accion, detalle) => {
  try {
    const nombre = state.role === 'emprendedor' ? state.profile?.nombre_marca : state.profile?.nombre;
    await supabase.from('auditoria_haruss').insert({
      usuario_id: state.user?.id || null,
      usuario_nombre: nombre || 'Sistema',
      rol: state.role || '-',
      accion,
      detalle
    });
  } catch (err) {
    console.warn('Audit skip:', err);
  }
};

// Copiar / WhatsApp
const shareWhatsApp = (text) => {
  const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
  window.open(url, '_blank', 'noopener,noreferrer');
};

const copyText = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    showToast('Copiado', 'Resumen copiado al portapapeles.');
  } catch (_) {
    alert(text);
  }
};

let deferredInstallPrompt = null;
let countdownTimerId = null;
let realtimeChannel = null;

// ==========================================
// TEMA CLARO / OSCURO
// ==========================================
const applyTheme = (theme) => {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('haruss_theme', theme);
};
applyTheme(localStorage.getItem('haruss_theme') || 'light');

const toggleTheme = () => {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  document.querySelectorAll('.theme-switch-knob').forEach(k => {
    k.textContent = next === 'dark' ? '🌙' : '☀️';
  });
};

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
});

const handleInstallAppClick = async () => {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    return;
  }
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const modal = document.createElement('div');
  modal.className = 'modal-bg';
  modal.innerHTML = `
    <div class="modal-card">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <h3 style="margin:0;">Instalar Haruss Cake</h3>
        <button id="closeInstallModal" class="btn btn-secondary" style="padding:4px 10px;">X</button>
      </div>
      ${isIOS
        ? `<p style="font-size:14px; line-height:1.5;">En Safari: toca <strong>Compartir</strong> y luego <strong>Agregar a inicio</strong>.</p>`
        : `<p style="font-size:14px; line-height:1.5;">Abre el menú del navegador (<strong>⋮</strong>) y toca <strong>Instalar aplicación</strong>.</p>`
      }
    </div>
  `;
  document.body.appendChild(modal);
  document.getElementById('closeInstallModal').onclick = () => modal.remove();
};

// ==========================================
// TÉRMINOS Y CONDICIONES
// ==========================================
const TERMS_HTML = `
  <div style="font-size:13px; line-height:1.55;">
    <p><strong>1. Uso de la Plataforma:</strong> Este portal es exclusivo para el control interno de Haruss Cake Showroom & Cafetería, su administración y los emprendimientos activos.</p>
    <p><strong>2. Renta Mensual y Puntualidad:</strong> Cada emprendimiento tiene un monto de renta y día límite de pago acordados en su contrato.</p>
    <p><strong>3. Visitas Quincenales:</strong> Es responsabilidad del emprendedor acudir el día asignado cada 2 semanas para surtir, rotar y revisar sus productos.</p>
    <p><strong>4. Doble Aprobación y Contratos:</strong> Todos los movimientos de stock (ingresos, ediciones y retiros), cortes de ventas y modificaciones al monto de renta requieren aprobación mutua.</p>
    <p><strong>5. Privacidad de Datos:</strong> La información financiera, contratos y retrasos de cada marca son estrictamente privados y solo visibles para el titular y la administración de Haruss Cake.</p>
  </div>
`;

const openTermsModal = (requireAccept = false, onAccept = null) => {
  const modal = document.createElement('div');
  modal.className = 'modal-bg';
  modal.innerHTML = `
    <div class="modal-card">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <h3 style="margin:0;">Términos y Condiciones · Haruss Cake</h3>
        ${requireAccept ? '' : `<button id="closeTermsBtn" class="btn btn-secondary" style="padding:4px 10px;">X</button>`}
      </div>
      ${TERMS_HTML}
      <div style="margin-top:14px; display:flex; gap:8px;">
        ${requireAccept
          ? `<button id="acceptTermsBtn" class="btn" style="flex:1;">He leído y acepto los Términos</button>`
          : `<button id="okTermsBtn" class="btn" style="flex:1;">Entendido</button>`}
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  if (requireAccept) {
    modal.querySelector('#acceptTermsBtn').onclick = async () => {
      if (onAccept) await onAccept();
      modal.remove();
    };
  } else {
    modal.querySelector('#closeTermsBtn').onclick = () => modal.remove();
    modal.querySelector('#okTermsBtn').onclick = () => modal.remove();
  }
};

// ==========================================
// MODAL DE DOBLE CONFIRMACIÓN
// ==========================================
const showDoubleConfirm = ({ title, message, warning, confirmLabel = 'Sí, confirmar', onConfirm }) => {
  const modal = document.createElement('div');
  modal.className = 'modal-bg';
  let step = 1;
  const renderStep = () => {
    if (step === 1) {
      modal.innerHTML = `
        <div class="modal-card" style="max-width:420px;">
          <h3 style="margin-top:0; color:#c53030;">${title}</h3>
          <p style="font-size:14px;">${message}</p>
          ${warning ? `<div style="background:#fff5f5; border:1px solid #feb2b2; border-radius:8px; padding:10px; font-size:13px; color:#9b2c2c; margin:10px 0;">${warning}</div>` : ''}
          <div style="display:flex; gap:8px; margin-top:14px;">
            <button id="dcNextBtn" class="btn" style="flex:1; background:#e53e3e;">Continuar</button>
            <button id="dcCancelBtn" class="btn btn-secondary" style="flex:1;">Cancelar</button>
          </div>
        </div>
      `;
      modal.querySelector('#dcCancelBtn').onclick = () => modal.remove();
      modal.querySelector('#dcNextBtn').onclick = () => { step = 2; renderStep(); };
    } else {
      modal.innerHTML = `
        <div class="modal-card" style="max-width:420px; border:2px solid #e53e3e;">
          <h3 style="margin-top:0; color:#9b2c2c;">Segunda confirmación</h3>
          <p style="font-size:14px;">Esta acción <strong>no se puede deshacer</strong>.</p>
          <p style="font-size:13px; color:var(--text-muted);">${message}</p>
          <div style="display:flex; gap:8px; margin-top:14px;">
            <button id="dcConfirmBtn" class="btn" style="flex:1; background:#c53030;">${confirmLabel}</button>
            <button id="dcCancelBtn" class="btn btn-secondary">Cancelar</button>
          </div>
        </div>
      `;
      modal.querySelector('#dcCancelBtn').onclick = () => modal.remove();
      modal.querySelector('#dcConfirmBtn').onclick = async () => {
        const btn = modal.querySelector('#dcConfirmBtn');
        btn.disabled = true;
        btn.textContent = 'Procesando...';
        try { await onConfirm(); } finally { modal.remove(); }
      };
    }
  };
  document.body.appendChild(modal);
  renderStep();
};

const clearCountdownTimer = () => {
  if (countdownTimerId) { clearInterval(countdownTimerId); countdownTimerId = null; }
};

const startEventCountdowns = () => {
  clearCountdownTimer();
  const updateAll = () => {
    const els = document.querySelectorAll('[data-event-target]');
    if (els.length === 0) { clearCountdownTimer(); return; }
    const now = Date.now();
    els.forEach(el => {
      const target = new Date(el.dataset.eventTarget).getTime();
      if (Number.isNaN(target)) return;
      const diff = target - now;
      if (diff <= 0) {
        el.innerHTML = `<span class="event-badge-live">¡Evento en curso!</span>`;
        return;
      }
      const d = Math.floor(diff / 86400000);
      const h = Math.floor((diff % 86400000) / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      el.innerHTML = `
        <div class="countdown-grid">
          <div class="cd-unit"><span class="cd-num">${String(d).padStart(2, '0')}</span><span class="cd-lbl">Días</span></div>
          <div class="cd-unit"><span class="cd-num">${String(h).padStart(2, '0')}</span><span class="cd-lbl">Horas</span></div>
          <div class="cd-unit"><span class="cd-num">${String(m).padStart(2, '0')}</span><span class="cd-lbl">Min</span></div>
          <div class="cd-unit"><span class="cd-num">${String(s).padStart(2, '0')}</span><span class="cd-lbl">Seg</span></div>
        </div>
      `;
    });
  };
  updateAll();
  countdownTimerId = setInterval(updateAll, 1000);
};

window.addEventListener('scroll', () => {
  const knobs = document.querySelectorAll('.oven-knob');
  if (knobs.length === 0) return;
  const y = window.scrollY || 0;
  knobs.forEach((k, idx) => {
    const mult = idx === 0 ? 0.35 : idx === 1 ? -0.25 : 0.45;
    k.style.transform = `rotate(${y * mult}deg)`;
  });
}, { passive: true });

const showLoader = (container) => {
  container.innerHTML = `<div class="oven-loader"><div class="oven-spinner"></div><span>Horno precalentándose...</span></div>`;
};

// ==========================================
// ESTADO GLOBAL Y PERSISTENCIA DE PESTAÑA
// ==========================================
const VALID_TABS = ['inicio', 'muro', 'mensajes', 'mapa', 'stock', 'ventas', 'renta', 'perfil', 'registros', 'auditoria', 'privacidad'];
const getInitialTab = () => {
  const hashTab = (window.location.hash || '').replace('#', '').trim();
  if (VALID_TABS.includes(hashTab)) return hashTab;
  const saved = localStorage.getItem('haruss_active_tab');
  if (VALID_TABS.includes(saved)) return saved;
  return 'inicio';
};

let state = {
  user: null,
  role: null,
  profile: null,
  activeTab: getInitialTab(),
  notifCount: 0,
  unreadMsgs: 0,
  pendingApps: 0,
  pendingMoves: 0,
  pendingCortes: 0,
  pendingRentChanges: 0,
  pendingPassReqs: 0,
  selectedChatUser: localStorage.getItem('haruss_chat_user') || null,
  selectedStockEmpId: localStorage.getItem('haruss_stock_emp') || null
};

const setActiveTab = (tab) => {
  state.activeTab = tab;
  localStorage.setItem('haruss_active_tab', tab);
  if (window.location.hash !== `#${tab}`) {
    window.history.pushState(null, '', `#${tab}`);
  }
};

window.addEventListener('hashchange', () => {
  const hashTab = (window.location.hash || '').replace('#', '').trim();
  if (state.user && VALID_TABS.includes(hashTab) && hashTab !== state.activeTab) {
    state.activeTab = hashTab;
    localStorage.setItem('haruss_active_tab', hashTab);
    renderShell();
  }
});

const isStaff = () => ['duena', 'admin', 'empleado'].includes(state.role);
const isAdmin = () => ['duena', 'admin'].includes(state.role);
const toAuthEmail = (input) => {
  const clean = input.trim().toLowerCase();
  return clean.includes('@') ? clean : `${clean.replace(/\D/g, '')}@harusscake.com`;
};
const fmtMoney = (n) => `$${Number(n || 0).toFixed(2)}`;
const fmtDate = (iso) => iso ? new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }) : '-';
const fmtOnlyDate = (d) => {
  if (!d) return '-';
  const p = String(d).slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : d;
};

const getTodayDayName = () => {
  const days = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  return days[new Date().getDay()];
};

const daysUntilDayOfMonth = (dayOfMonth) => {
  if (!dayOfMonth) return null;
  const hoy = new Date();
  const y = hoy.getFullYear();
  const m = hoy.getMonth();
  let target = new Date(y, m, Number(dayOfMonth));
  const todayMidnight = new Date(y, m, hoy.getDate());
  if (target < todayMidnight) target = new Date(y, m + 1, Number(dayOfMonth));
  return Math.round((target - todayMidnight) / 86400000);
};

const calcRentDelayDays = (diaPago, pagada) => {
  if (!diaPago || pagada) return 0;
  const hoy = new Date();
  const limite = new Date(hoy.getFullYear(), hoy.getMonth(), Number(diaPago));
  const diff = Math.floor((new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()) - limite) / 86400000);
  return diff > 0 ? diff : 0;
};

const calcConsistencyScore = (emp, visits = []) => {
  let score = 100;
  const delay = Number(emp.dias_retraso_ultimo_pago || calcRentDelayDays(emp.dia_pago_renta, emp.renta_pagada_mes));
  score -= Math.min(40, delay * 5);
  const myVisits = visits.filter(v => v.emprendedor_id === emp.id);
  const faltas = myVisits.filter(v => v.estado === 'no_asistio').length;
  score -= Math.min(40, faltas * 15);
  score = Math.max(0, Math.min(100, score));
  const medal = score >= 85 ? { label: 'Oro', cls: 'medal-oro' } : score >= 65 ? { label: 'Plata', cls: 'medal-plata' } : { label: 'Bronce', cls: 'medal-bronce' };
  return { score, medal, delay, faltas, totalVisits: myVisits.length };
};

const uploadContratoFile = async (empId, file) => {
  if (!file) return null;
  const path = `${empId}/${Date.now()}_${file.name.replace(/\s+/g, '_')}`;
  const { error } = await supabase.storage.from('contratos').upload(path, file);
  if (error) {
    alert('Error al subir el contrato: ' + error.message);
    return null;
  }
  const { data } = supabase.storage.from('contratos').getPublicUrl(path);
  return data.publicUrl;
};

// ==========================================
// SUPABASE REALTIME (ACTUALIZACIÓN EN VIVO)
// ==========================================
const stopRealtime = () => {
  if (realtimeChannel) {
    supabase.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
};

const startRealtime = () => {
  stopRealtime();
  if (!state.user || state.role === 'empleado') return;

  realtimeChannel = supabase
    .channel('haruss-live')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'mensajes_internos' }, (payload) => {
      const m = payload.new;
      if (m.destinatario_id === state.user.id) {
        showToast('Nuevo mensaje', m.mensaje.slice(0, 60), () => {
          state.selectedChatUser = m.remitente_id;
          localStorage.setItem('haruss_chat_user', m.remitente_id);
          setActiveTab('mensajes');
          renderShell();
        });
        if (state.activeTab === 'mensajes') {
          const c = document.getElementById('tabContent');
          if (c) renderMensajes(c);
        } else {
          refreshNotifications().then(updateTopBadges);
        }
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'movimientos_stock' }, () => {
      refreshNotifications().then(() => {
        updateTopBadges();
        if (state.activeTab === 'stock') {
          const c = document.getElementById('tabContent');
          if (c) renderStock(c);
        }
      });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'cortes_showroom' }, () => {
      refreshNotifications().then(() => {
        updateTopBadges();
        if (state.activeTab === 'ventas') {
          const c = document.getElementById('tabContent');
          if (c) renderVentas(c);
        }
      });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'solicitudes_renta' }, () => {
      refreshNotifications().then(() => {
        updateTopBadges();
        if (state.activeTab === 'renta' && state.role === 'emprendedor') {
          const c = document.getElementById('tabContent');
          if (c) renderRentaEmprendedor(c);
        }
      });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'solicitudes_password' }, () => {
      if (state.role === 'duena') {
        showToast('Solicitud de contraseña', 'Alguien solicitó recuperar su acceso.', () => {
          setActiveTab('privacidad');
          renderShell();
        });
        refreshNotifications().then(() => {
          updateTopBadges();
          if (state.activeTab === 'privacidad') {
            const c = document.getElementById('tabContent');
            if (c) renderPrivacidad(c);
          }
        });
      }
    })
    .subscribe();
};

const updateTopBadges = () => {
  const menuBtn = document.getElementById('openDrawerBtn');
  if (menuBtn) {
    menuBtn.innerHTML = `☰ Menú ${state.notifCount > 0 ? `<span class="badge-notif">${state.notifCount}</span>` : ''}`;
  }
};

// ==========================================
// 1. LOGIN, OLVIDÉ MI CONTRASEÑA Y REGISTRO
// ==========================================
const renderLogin = () => {
  stopRealtime();
  clearCountdownTimer();
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const keepChecked = localStorage.getItem('haruss_keep_signed_in') !== 'false';

  app.innerHTML = `
    <div class="auth-card" style="max-width:420px; margin:32px auto;">
      <div style="display:flex; justify-content:flex-end; margin-bottom:6px;">
        <button id="loginThemeBtn" class="theme-switch" type="button" title="Cambiar tema">
          <span class="theme-switch-knob">${isDark ? '🌙' : '☀️'}</span>
        </button>
      </div>
      <div style="text-align:center; margin-bottom:14px;">
        <img src="/logo-haruss.png" alt="Haruss Cake" class="logo-hero" onerror="this.style.display='none'" />
        <h2 style="margin:8px 0 2px;">Haruss Cake</h2>
        <p style="font-size:13px; color:var(--text-muted); margin:0;">Showroom & Cafetería</p>
      </div>

      <form id="loginForm" autocomplete="off">
        <div class="form-group">
          <label style="font-size:12px; font-weight:600;">Teléfono (10 dígitos) o Usuario</label>
          <input type="text" id="loginUser" class="form-input" placeholder="Usuario" autocomplete="off" required />
        </div>
        <div class="form-group">
          <label style="font-size:12px; font-weight:600;">Contraseña</label>
          <input type="password" id="loginPass" class="form-input" placeholder="Contraseña" autocomplete="off" required />
        </div>
        <label style="display:flex; align-items:center; gap:8px; font-size:13px; margin-bottom:12px; cursor:pointer;">
          <input type="checkbox" id="keepSignedInChk" ${keepChecked ? 'checked' : ''} />
          <span>Mantener mi sesión iniciada</span>
        </label>
        <button type="submit" class="btn" style="width:100%;">Iniciar Sesión</button>
      </form>

      <div style="text-align:center; margin-top:10px;">
        <button type="button" id="forgotPassBtn" style="background:none; border:none; color:var(--accent); font-size:12px; font-weight:700; cursor:pointer; text-decoration:underline;">
          ¿Olvidaste tu contraseña?
        </button>
      </div>

      <div style="text-align:center; margin-top:14px; border-top:1px solid var(--border-color); padding-top:12px;">
        <button id="openRegisterBtn" class="btn btn-secondary" style="width:100%; margin-bottom:8px;">Registrar Emprendimiento</button>
        <button id="loginInstallBtn" class="btn" style="width:100%;">Descargar App</button>
      </div>

      ${renderBaguetteFooter()}
    </div>
  `;

  document.getElementById('loginThemeBtn').onclick = toggleTheme;
  document.getElementById('loginForm').onsubmit = async (e) => {
    e.preventDefault();
    const keep = document.getElementById('keepSignedInChk').checked;
    localStorage.setItem('haruss_keep_signed_in', keep ? 'true' : 'false');
    const { error } = await supabase.auth.signInWithPassword({
      email: toAuthEmail(document.getElementById('loginUser').value.trim()),
      password: document.getElementById('loginPass').value
    });
    if (error) alert('Credenciales inválidas: ' + error.message);
    else initApp();
  };

  document.getElementById('forgotPassBtn').onclick = () => {
    const modal = document.createElement('div');
    modal.className = 'modal-bg';
    modal.innerHTML = `
      <div class="modal-card" style="max-width:420px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
          <h3 style="margin:0;">Recuperar contraseña</h3>
          <button id="closeForgotBtn" class="btn btn-secondary" style="padding:4px 10px;">X</button>
        </div>
        <p style="font-size:13px; color:var(--text-muted);">
          Ingresa tu teléfono (10 dígitos) o correo. Le llegará una solicitud a <strong>Betty</strong> en su panel de <em>Contraseñas y Privacidad</em> para que te comparta tu clave.
        </p>
        <form id="forgotForm">
          <div class="form-group">
            <input type="text" id="forgotUser" class="form-input" placeholder="Teléfono (10 dígitos) o correo" required />
          </div>
          <button type="submit" class="btn" style="width:100%;">Enviar solicitud a Betty</button>
        </form>
      </div>
    `;
    document.body.appendChild(modal);
    document.getElementById('closeForgotBtn').onclick = () => modal.remove();

    document.getElementById('forgotForm').onsubmit = async (e) => {
      e.preventDefault();
      const raw = document.getElementById('forgotUser').value.trim();
      const email = toAuthEmail(raw);
      const digits = raw.replace(/\D/g, '');

      const { data: staff } = await supabase.from('perfiles_harus').select('*').eq('correo', email).maybeSingle();
      if (staff?.rol === 'duena') {
        alert('La cuenta de Betty (Dueña) solo se puede restablecer directamente desde Supabase.');
        modal.remove();
        return;
      }

      let emp = null;
      if (digits.length === 10) {
        const res = await supabase.from('emprendedores').select('*').eq('telefono_login', digits).maybeSingle();
        emp = res.data;
      }
      if (!emp && staff?.id) {
        const res = await supabase.from('emprendedores').select('*').eq('id', staff.id).maybeSingle();
        emp = res.data;
      }

      const target = staff || emp;
      if (!target) return alert('No encontramos una cuenta con ese teléfono o correo.');

      const { error } = await supabase.from('solicitudes_password').insert({
        usuario_id: target.id,
        correo_o_telefono: staff ? staff.correo : (emp.telefono_login || raw),
        nombre_mostrar: staff ? staff.nombre : emp.nombre_marca,
        rol: staff ? staff.rol : 'emprendedor',
        clave_actual: target.clave_respaldo || '(Aún no registrada — cambiar desde Supabase o Perfil)',
        estado: 'pendiente'
      });

      if (error) return alert('Error al enviar solicitud: ' + error.message);
      alert('Solicitud enviada. Betty revisará tu petición en "Contraseñas y Privacidad".');
      modal.remove();
    };
  };

  document.getElementById('openRegisterBtn').onclick = renderRegisterModal;
  document.getElementById('loginInstallBtn').onclick = handleInstallAppClick;
};

const renderRegisterModal = () => {
  const modal = document.createElement('div');
  modal.className = 'modal-bg';
  modal.innerHTML = `
    <div class="modal-card">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
        <h3 style="margin:0;">Registro de Emprendimiento</h3>
        <button id="closeReg" class="btn btn-secondary" style="padding:4px 10px;">X</button>
      </div>
      <form id="registerForm" autocomplete="off">
        <div class="form-group"><label>Nombre del Emprendimiento *</label><input type="text" id="regMarca" class="form-input" required /></div>
        <div class="form-group"><label>Logotipo (Imagen)</label><input type="file" id="regLogo" class="form-input" accept="image/*" /></div>
        <div class="form-group">
          <label>Encargados (máx. 4) *</label>
          <div id="encargadosContainer"><input type="text" class="form-input enc-input" placeholder="Encargado 1 (Principal)" required style="margin-bottom:6px;" /></div>
          <button type="button" id="addEncBtn" class="btn btn-secondary" style="font-size:12px; padding:4px 10px;">+ Agregar encargado</button>
        </div>
        <div class="form-group"><label>Teléfono a 10 dígitos *</label><input type="tel" id="regTel" class="form-input" pattern="[0-9]{10}" maxlength="10" required /></div>
        <div class="form-group"><label>Contraseña *</label><input type="password" id="regPass" class="form-input" minlength="6" required /></div>
        <div class="form-group"><label>Giro *</label><input type="text" id="regGiro" class="form-input" required /></div>
        <div class="form-group">
          <label>Tipo de productos *</label>
          <select id="regTipo" class="form-input" required>
            <option value="alimento">Alimento</option><option value="prenda">Prenda</option>
            <option value="coleccionable">Coleccionable</option><option value="consumibles">Consumibles</option>
            <option value="llaveros">Llaveros</option><option value="otro">Otro</option>
          </select>
        </div>
        <div class="form-group" id="otroWrap" style="display:none;"><label>Especifica *</label><input type="text" id="regTipoOtro" class="form-input" /></div>
        <label style="display:flex; align-items:center; gap:8px; font-size:13px; margin-bottom:12px; cursor:pointer;">
          <input type="checkbox" id="regTermsChk" required />
          <span>Acepto los <a href="#" id="regTermsLink" style="color:var(--accent); font-weight:700;">Términos y Condiciones</a></span>
        </label>
        <button type="submit" class="btn" style="width:100%;">Enviar Solicitud de Registro</button>
      </form>
    </div>
  `;
  document.body.appendChild(modal);
  document.getElementById('closeReg').onclick = () => modal.remove();
  document.getElementById('regTermsLink').onclick = (e) => { e.preventDefault(); openTermsModal(false); };
  let encCount = 1;
  document.getElementById('addEncBtn').onclick = () => {
    if (encCount >= 4) return alert('Máximo 4 encargados.');
    encCount++;
    const i = document.createElement('input');
    i.type = 'text'; i.className = 'form-input enc-input'; i.placeholder = `Encargado ${encCount}`; i.style.marginBottom = '6px';
    document.getElementById('encargadosContainer').appendChild(i);
  };
  document.getElementById('regTipo').onchange = (e) => {
    document.getElementById('otroWrap').style.display = e.target.value === 'otro' ? 'block' : 'none';
  };
  document.getElementById('registerForm').onsubmit = async (e) => {
    e.preventDefault();
    const marca = document.getElementById('regMarca').value.trim();
    const tel = document.getElementById('regTel').value.replace(/\D/g, '');
    const pass = document.getElementById('regPass').value;
    const giro = document.getElementById('regGiro').value.trim();
    const tipo = document.getElementById('regTipo').value;
    const tipoOtro = document.getElementById('regTipoOtro').value.trim();
    const encargados = Array.from(document.querySelectorAll('.enc-input')).map(i => i.value.trim()).filter(Boolean);
    const logoFile = document.getElementById('regLogo').files[0];

    const { data: authData, error: authErr } = await supabase.auth.signUp({
      email: `${tel}@harusscake.com`, password: pass, options: { data: { nombre: marca } }
    });
    if (authErr) return alert('Error al crear cuenta: ' + authErr.message);

    let logoUrl = null;
    if (logoFile) {
      const path = `${authData.user.id}/${Date.now()}_${logoFile.name}`;
      const { error: upErr } = await supabase.storage.from('logos').upload(path, logoFile);
      if (!upErr) logoUrl = supabase.storage.from('logos').getPublicUrl(path).data.publicUrl;
    }

    const { error: dbErr } = await supabase.from('emprendedores').insert({
      id: authData.user.id,
      nombre_marca: marca,
      nombre_titular: encargados[0] || marca,
      logo_url: logoUrl,
      encargados,
      telefono_login: tel,
      giro,
      tipo_producto: tipo,
      tipo_producto_otro: tipo === 'otro' ? tipoOtro : null,
      estado: 'pendiente',
      clave_respaldo: pass,
      terminos_aceptados_el: new Date().toISOString()
    });
    if (dbErr) return alert('Error al guardar perfil: ' + dbErr.message);
    alert('Registro enviado. Betty revisará y aprobará tu cuenta pronto.');
    modal.remove();
    await supabase.auth.signOut();
  };
};

// ==========================================
// 2. NOTIFICACIONES Y SHELL
// ==========================================
const refreshNotifications = async () => {
  if (state.role === 'empleado') {
    state.unreadMsgs = 0; state.pendingApps = 0; state.pendingMoves = 0;
    state.pendingCortes = 0; state.pendingRentChanges = 0; state.pendingPassReqs = 0;
    state.notifCount = 0;
    return;
  }

  const uid = state.user.id;
  const { count: unread } = await supabase.from('mensajes_internos').select('*', { count: 'exact', head: true }).eq('destinatario_id', uid).eq('leido', false);
  state.unreadMsgs = unread || 0;

  if (isAdmin()) {
    const [{ count: pApps }, { count: pMoves }, { count: pCortes }, { count: pRent }] = await Promise.all([
      supabase.from('emprendedores').select('*', { count: 'exact', head: true }).eq('estado', 'pendiente'),
      supabase.from('movimientos_stock').select('*', { count: 'exact', head: true }).in('estado', ['pendiente', 'pendiente_admin']),
      supabase.from('cortes_showroom').select('*', { count: 'exact', head: true }).eq('estado', 'pendiente_emprendedor'),
      supabase.from('solicitudes_renta').select('*', { count: 'exact', head: true }).eq('estado', 'pendiente_emprendedor')
    ]);
    state.pendingApps = pApps || 0;
    state.pendingMoves = pMoves || 0;
    state.pendingCortes = pCortes || 0;
    state.pendingRentChanges = pRent || 0;
  } else if (state.role === 'emprendedor') {
    const [{ count: pCortes }, { count: pRent }, { count: pMoves }] = await Promise.all([
      supabase.from('cortes_showroom').select('*', { count: 'exact', head: true }).eq('emprendedor_id', uid).eq('estado', 'pendiente_emprendedor'),
      supabase.from('solicitudes_renta').select('*', { count: 'exact', head: true }).eq('emprendedor_id', uid).eq('estado', 'pendiente_emprendedor'),
      supabase.from('movimientos_stock').select('*', { count: 'exact', head: true }).eq('emprendedor_id', uid).eq('estado', 'pendiente_emprendedor')
    ]);
    state.pendingCortes = pCortes || 0;
    state.pendingRentChanges = pRent || 0;
    state.pendingMoves = pMoves || 0;
    state.pendingApps = 0;
  }

  if (state.role === 'duena') {
    const { count: pPass } = await supabase.from('solicitudes_password').select('*', { count: 'exact', head: true }).eq('estado', 'pendiente');
    state.pendingPassReqs = pPass || 0;
  } else {
    state.pendingPassReqs = 0;
  }

  state.notifCount = state.unreadMsgs + state.pendingApps + state.pendingMoves + state.pendingCortes + state.pendingRentChanges + state.pendingPassReqs;
};

const renderShell = async () => {
  clearCountdownTimer();
  await refreshNotifications();

  const nombreMostrar = state.role === 'emprendedor' ? state.profile.nombre_marca : state.profile.nombre;
  const isPendiente = state.role === 'emprendedor' && (state.profile.estado || '').toLowerCase() !== 'activo';

  if (isPendiente) {
    app.innerHTML = `
      <div class="auth-card" style="max-width:460px; margin:50px auto; text-align:center;">
        <h2>Cuenta en revisión</h2>
        <p>${(state.profile.estado || '').toLowerCase() === 'rechazado'
          ? `Tu solicitud fue rechazada. Motivo: <strong>${state.profile.motivo_rechazo || 'Sin especificar'}</strong>`
          : 'Tu registro de <strong>' + state.profile.nombre_marca + '</strong> está pendiente de aprobación por Betty.'}</p>
        <button id="logoutBtn" class="btn btn-secondary">Cerrar Sesión</button>
      </div>
    `;
    document.getElementById('logoutBtn').onclick = () => { stopRealtime(); logout(); };
    return;
  }

  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  let menuItems = [];
  if (state.role === 'empleado') {
    // Kevin: únicamente registrar ventas y su perfil
    menuItems = [
      { id: 'ventas', label: 'Registrar Ventas', badge: 0 },
      { id: 'perfil', label: 'Perfil / Clave', badge: 0 }
    ];
    if (!['ventas', 'perfil'].includes(state.activeTab)) {
      setActiveTab('ventas');
    }
  } else {
    menuItems = [
      { id: 'inicio', label: 'Inicio', badge: 0 },
      { id: 'muro', label: 'Muro Comunitario', badge: 0 },
      { id: 'mensajes', label: 'Mensajes', badge: state.unreadMsgs },
      { id: 'mapa', label: 'Mapa de Racks', badge: 0 },
      { id: 'stock', label: 'Stock e Inventario', badge: state.pendingMoves },
      { id: 'ventas', label: 'Ventas y Cortes', badge: state.pendingCortes }
    ];
    if (state.role === 'emprendedor') {
      menuItems.push({ id: 'renta', label: 'Mi Renta y Contrato', badge: state.pendingRentChanges });
    }
    menuItems.push({ id: 'perfil', label: 'Perfil / QR / Clave', badge: 0 });
    if (isAdmin()) {
      menuItems.push({ id: 'registros', label: 'Emprendedores / Rentas', badge: state.pendingApps + state.pendingRentChanges });
      menuItems.push({ id: 'auditoria', label: 'Bitácora de Auditoría', badge: 0 });
    }
    if (state.role === 'duena') {
      menuItems.push({ id: 'privacidad', label: 'Contraseñas y Privacidad', badge: state.pendingPassReqs });
    }
  }

  app.innerHTML = `
    <header class="top-bar">
      <div style="display:flex; align-items:center; gap:10px;">
        <button id="openDrawerBtn" class="menu-btn">
          ☰ Menú ${state.notifCount > 0 ? `<span class="badge-notif">${state.notifCount}</span>` : ''}
        </button>
        <div>
          <strong style="font-size:15px;">Haruss Cake</strong><br>
          <small style="color:var(--text-muted);">${nombreMostrar} · ${state.role.toUpperCase()}</small>
        </div>
      </div>
      <div style="display:flex; align-items:center; gap:8px;">
        <button id="themeToggleBtn" class="theme-switch" type="button" title="Cambiar tema Sol/Luna">
          <span class="theme-switch-knob">${isDark ? '🌙' : '☀️'}</span>
        </button>
        <button id="enablePushBtn" class="btn btn-secondary" style="padding:6px 10px; font-size:12px;">🔔 Avisos</button>
        <button id="installAppBtn" class="btn" style="padding:6px 10px; font-size:12px;">Descargar App</button>
        <button id="logoutBtn" class="btn btn-secondary" style="padding:6px 10px; font-size:12px;">Salir</button>
      </div>
    </header>

    <div id="drawerOverlay" class="drawer-overlay"></div>
    <nav id="sideDrawer" class="drawer">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <strong>Navegación</strong>
        <button id="closeDrawerBtn" class="btn btn-secondary" style="padding:2px 8px;">X</button>
      </div>
      ${menuItems.map(item => `
        <button class="drawer-item ${state.activeTab === item.id ? 'active' : ''}" data-tab="${item.id}">
          <span>${item.label}</span>
          ${item.badge > 0 ? `<span class="badge-notif">${item.badge}</span>` : ''}
        </button>
      `).join('')}
      <button id="drawerTermsBtn" class="drawer-item" style="margin-top:auto;">Términos y Condiciones</button>
    </nav>

    <main id="tabContent" style="padding:16px; max-width:980px; margin:0 auto;"></main>
    <footer style="text-align:center; padding:18px 16px; font-size:12px; color:var(--text-muted);">
      <a href="#" id="footerTermsLink" style="color:var(--accent); font-weight:600;">Términos y Condiciones</a> · Haruss Cake Showroom
      ${renderBaguetteFooter()}
    </footer>
  `;

  document.getElementById('themeToggleBtn').onclick = toggleTheme;
  document.getElementById('enablePushBtn').onclick = registerPushNotifications;
  document.getElementById('installAppBtn').onclick = handleInstallAppClick;
  document.getElementById('logoutBtn').onclick = () => { stopRealtime(); logout(); };
  document.getElementById('drawerTermsBtn').onclick = () => openTermsModal(false);
  document.getElementById('footerTermsLink').onclick = (e) => { e.preventDefault(); openTermsModal(false); };

  const drawer = document.getElementById('sideDrawer');
  const overlay = document.getElementById('drawerOverlay');
  const closeDrawer = () => { drawer.classList.remove('open'); overlay.classList.remove('open'); };
  document.getElementById('openDrawerBtn').onclick = () => { drawer.classList.add('open'); overlay.classList.add('open'); };
  document.getElementById('closeDrawerBtn').onclick = closeDrawer;
  overlay.onclick = closeDrawer;

  document.querySelectorAll('.drawer-item[data-tab]').forEach(btn => {
    btn.onclick = () => { setActiveTab(btn.dataset.tab); closeDrawer(); renderShell(); };
  });

  if (state.role === 'emprendedor' && !state.profile.terminos_aceptados_el) {
    openTermsModal(true, async () => {
      const now = new Date().toISOString();
      await supabase.from('emprendedores').update({ terminos_aceptados_el: now }).eq('id', state.user.id);
      state.profile.terminos_aceptados_el = now;
    });
  }

  if (state.role === 'empleado' && !['ventas', 'perfil'].includes(state.activeTab)) {
    setActiveTab('ventas');
  }
  const container = document.getElementById('tabContent');
  showLoader(container);
  if (state.activeTab === 'inicio') await renderInicio(container);
  else if (state.activeTab === 'muro') await renderMuro(container);
  else if (state.activeTab === 'mensajes') await renderMensajes(container);
  else if (state.activeTab === 'mapa') await renderMapa(container);
  else if (state.activeTab === 'stock') await renderStock(container);
  else if (state.activeTab === 'ventas') await renderVentas(container);
  else if (state.activeTab === 'renta' && state.role === 'emprendedor') await renderRentaEmprendedor(container);
  else if (state.activeTab === 'perfil') await renderPerfil(container);
  else if (state.activeTab === 'registros' && isAdmin()) await renderRegistros(container);
  else if (state.activeTab === 'auditoria' && isAdmin()) await renderAuditoria(container);
  else if (state.activeTab === 'privacidad' && state.role === 'duena') await renderPrivacidad(container);
  else {
    setActiveTab(state.role === 'empleado' ? 'ventas' : 'inicio');
    await (state.role === 'empleado' ? renderVentas(container) : renderInicio(container));
  }
};

// ==========================================
// 3. INICIO (STOCK BAJO + PRÓXIMOS CORTES + ASISTENCIA)
// ==========================================
const renderInicio = async (container) => {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const todayISO = now.toISOString().slice(0, 10);
  const todayDayName = getTodayDayName();

  const [{ data: sales }, { data: anuncios }, { data: visits }, { data: emps }, { data: rentReqs }, { data: cortes }, { data: allProds }] = await Promise.all([
    supabase.from('ventas_showroom').select('*').gte('creado_el', monthStart),
    supabase.from('muro_anuncios').select('*').eq('es_evento', true).gte('fecha_evento', now.toISOString()).order('fecha_evento', { ascending: true }),
    supabase.from('visitas_showroom').select('*').order('creado_el', { ascending: false }),
    supabase.from('emprendedores').select('*').order('nombre_marca'),
    supabase.from('solicitudes_renta').select('*').eq('estado', 'pendiente_emprendedor'),
    supabase.from('cortes_showroom').select('*').eq('estado', 'pendiente_emprendedor'),
    supabase.from('productos_showroom').select('*')
  ]);

  const activeEmps = (emps || []).filter(e => (e.estado || '').toLowerCase() === 'activo');
  const myVisibleEvents = (anuncios || []).filter(a => {
    if (isStaff()) return true;
    const excluidos = Array.isArray(a.excluidos) ? a.excluidos : [];
    return !excluidos.includes(state.user.id);
  });

  if (isAdmin()) {
    const totalVentasMes = (sales || []).reduce((acc, v) => acc + Number(v.total_cobrado || 0), 0);
    const visitasHoy = activeEmps.filter(e => (e.dia_visita || '').toLowerCase() === todayDayName.toLowerCase());
    const conRetraso = activeEmps.filter(e => calcRentDelayDays(e.dia_pago_renta, e.renta_pagada_mes) > 0);
    const lowStock = (allProds || []).filter(p => Number(p.stock) < 3);
    const proximosCortes = activeEmps.filter(e => {
      const d = daysUntilDayOfMonth(e.dia_corte);
      return d !== null && d <= 3;
    });

    container.innerHTML = `
      <div class="card-panel" style="display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
        <img src="/logo-haruss.png" alt="Haruss Cake" class="logo-hero" onerror="this.style.display='none'" />
        <div>
          <h2 style="margin:0;">Hola, ${state.profile.nombre}</h2>
          <p style="margin:4px 0 0; color:var(--text-muted); font-size:13px;">Resumen del showroom · ${todayDayName} ${fmtOnlyDate(todayISO)}</p>
        </div>
      </div>

      ${proximosCortes.length > 0 ? `
        <div class="card-panel" style="background:var(--accent-soft); border-color:var(--accent);">
          <strong>⏰ Recordatorio de cortes próximos (3 días o menos):</strong><br>
          <small>${proximosCortes.map(e => `${e.nombre_marca} (día ${e.dia_corte}, en ${daysUntilDayOfMonth(e.dia_corte)} días)`).join(' · ')}</small>
        </div>
      ` : ''}

      <div class="vitrina-grid">
        <div class="vitrina-card"><div class="vitrina-label">Ventas del mes</div><div class="vitrina-value">${fmtMoney(totalVentasMes)}</div></div>
        <div class="vitrina-card"><div class="vitrina-label">Solicitudes pendientes</div><div class="vitrina-value">${state.pendingApps + state.pendingMoves}</div></div>
        <div class="vitrina-card"><div class="vitrina-label">Stock bajo (&lt;3 pzas)</div><div class="vitrina-value" style="color:${lowStock.length > 0 ? '#d97706' : '#2f855a'};">${lowStock.length}</div></div>
        <div class="vitrina-card"><div class="vitrina-label">Rentas con retraso</div><div class="vitrina-value" style="color:${conRetraso.length > 0 ? '#e53e3e' : '#2f855a'};">${conRetraso.length}</div></div>
      </div>

      ${lowStock.length > 0 ? `
        <section class="card-panel">
          <h3 style="margin-top:0;">Productos con stock bajo (&lt;3 piezas)</h3>
          ${lowStock.slice(0, 8).map(p => {
            const marca = activeEmps.find(e => e.id === p.emprendedor_id)?.nombre_marca || 'Marca';
            return `<div class="receipt-row"><div><strong>${p.nombre}</strong> · ${marca}</div><span class="badge-low-stock">${p.stock} pzas</span></div>`;
          }).join('')}
        </section>
      ` : ''}

      <section class="card-panel">
        <h3 style="margin-top:0;">Visitas programadas para hoy (${todayDayName})</h3>
        ${visitasHoy.length === 0 ? '<p style="color:var(--text-muted); font-size:13px;">No hay visitas programadas hoy.</p>' : visitasHoy.map(e => {
          const reg = (visits || []).find(v => v.emprendedor_id === e.id && String(v.fecha_visita).slice(0, 10) === todayISO);
          return `
            <div class="receipt-row">
              <div><strong>${e.nombre_marca}</strong> · ${reg ? (reg.estado === 'asistio' ? '✅ Asistió' : '❌ No asistió') : 'Pendiente de confirmar'}</div>
              ${!reg ? `
                <div style="display:flex; gap:6px;">
                  <button class="btn mark-visit-btn" data-id="${e.id}" data-marca="${e.nombre_marca}" data-estado="asistio" style="padding:5px 10px;">Asistió</button>
                  <button class="btn btn-secondary mark-visit-btn" data-id="${e.id}" data-marca="${e.nombre_marca}" data-estado="no_asistio" style="padding:5px 10px;">No asistió</button>
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </section>

      <section class="card-panel">
        <h3 style="margin-top:0;">Próximos Eventos</h3>
        ${myVisibleEvents.length === 0 ? '<p style="color:var(--text-muted); font-size:13px;">No hay eventos programados.</p>' : myVisibleEvents.map(ev => `
          <div class="event-countdown-box"><strong>📅 ${ev.titulo}</strong> (${fmtDate(ev.fecha_evento)})<div data-event-target="${ev.fecha_evento}"></div></div>
        `).join('')}
      </section>
    `;

    container.querySelectorAll('.mark-visit-btn').forEach(btn => {
      btn.onclick = async () => {
        const { error } = await supabase.from('visitas_showroom').upsert({
          emprendedor_id: btn.dataset.id,
          fecha_visita: todayISO,
          estado: btn.dataset.estado,
          registrado_por: state.profile.nombre
        }, { onConflict: 'emprendedor_id,fecha_visita' });
        if (error) return alert('Error al guardar visita: ' + error.message);
        await logAudit('Visita', `Marcó ${btn.dataset.estado} para ${btn.dataset.marca}`);
        showToast('Visita registrada', `${btn.dataset.marca}: ${btn.dataset.estado === 'asistio' ? 'Asistió' : 'No asistió'}`);
        await renderInicio(container);
      };
    });
  } else {
    const mySales = (sales || []).filter(v => v.emprendedor_id === state.user.id);
    const totalMySales = mySales.reduce((acc, v) => acc + Number(v.total_cobrado || 0), 0);
    const myCortes = (cortes || []).filter(c => c.emprendedor_id === state.user.id);
    const myRentReqs = (rentReqs || []).filter(r => r.emprendedor_id === state.user.id);
    const myLowStock = (allProds || []).filter(p => p.emprendedor_id === state.user.id && Number(p.stock) < 3);
    const me = activeEmps.find(e => e.id === state.user.id) || state.profile;
    const c = calcConsistencyScore(me, visits || []);
    const tocaHoy = (me.dia_visita || '').toLowerCase() === todayDayName.toLowerCase();
    const visitaHoyReg = (visits || []).find(v => v.emprendedor_id === state.user.id && String(v.fecha_visita).slice(0, 10) === todayISO);
    const diasCorte = daysUntilDayOfMonth(me.dia_corte);

    container.innerHTML = `
      <div class="card-panel" style="display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
        <img src="/logo-haruss.png" alt="Haruss Cake" class="logo-hero" onerror="this.style.display='none'" />
        <div>
          <h2 style="margin:0;">Hola, ${me.nombre_marca}</h2>
          <p style="margin:4px 0 0; color:var(--text-muted); font-size:13px;">Consistencia: <span class="medal-badge ${c.medal.cls}">${c.medal.label} (${c.score}%)</span></p>
        </div>
      </div>

      ${tocaHoy ? `<div class="card-panel" style="background:var(--accent-soft); border-color:var(--accent);"><strong>🔔 ¡Hoy te toca visita al showroom (${todayDayName})!</strong> Recuerda pasar a surtir tu producto.</div>` : ''}
      ${visitaHoyReg ? `
        <div class="card-panel" style="background:${visitaHoyReg.estado === 'asistio' ? '#f0fff4' : '#fff5f5'}; border-color:${visitaHoyReg.estado === 'asistio' ? '#2f855a' : '#c53030'};">
          <strong>${visitaHoyReg.estado === 'asistio' ? '✅ Asistencia registrada hoy' : '❌ Falta registrada hoy'}</strong>
          <small style="display:block; color:var(--text-muted); margin-top:2px;">Registrado por: ${visitaHoyReg.registrado_por || 'Haruss Cake'} · ${fmtOnlyDate(visitaHoyReg.fecha_visita)}</small>
        </div>
      ` : ''}
      ${diasCorte !== null && diasCorte <= 3 ? `<div class="card-panel" style="background:#fef3c7; border-color:#f59e0b;"><strong>⏰ Tu próximo corte es en ${diasCorte === 0 ? 'HOY' : `${diasCorte} días`}</strong> (día ${me.dia_corte}).</div>` : ''}

      ${myRentReqs.length > 0 ? `
        <div class="card-panel" style="border:2px solid #f6ad55;">
          <h4 style="margin-top:0;">Tienes ${myRentReqs.length} solicitud(es) de cambio de renta pendiente(s)</h4>
          <button type="button" id="goToRentaBtn" class="btn">Ir a Mi Renta y Contrato</button>
        </div>
      ` : ''}

      <div class="vitrina-grid">
        <div class="vitrina-card"><div class="vitrina-label">Mis ventas del mes</div><div class="vitrina-value">${fmtMoney(totalMySales)}</div></div>
        <div class="vitrina-card"><div class="vitrina-label">Cortes por aprobar</div><div class="vitrina-value">${myCortes.length}</div></div>
        <div class="vitrina-card"><div class="vitrina-label">Mi renta (Día ${me.dia_pago_renta || '-'})</div><div class="vitrina-value">${fmtMoney(me.monto_renta)}</div><small style="color:${me.renta_pagada_mes ? '#2f855a' : (c.delay > 0 ? '#e53e3e' : 'var(--text-muted)')};">${me.renta_pagada_mes ? 'PAGADA' : (c.delay > 0 ? `Retraso de ${c.delay} días` : 'Al corriente')}</small></div>
        <div class="vitrina-card"><div class="vitrina-label">Stock bajo (&lt;3)</div><div class="vitrina-value" style="color:${myLowStock.length > 0 ? '#d97706' : '#2f855a'};">${myLowStock.length}</div></div>
      </div>

      ${myLowStock.length > 0 ? `
        <section class="card-panel">
          <h4 style="margin-top:0;">Productos por agotarse (resurtir pronto)</h4>
          ${myLowStock.map(p => `<div class="receipt-row"><div><strong>${p.nombre}</strong></div><span class="badge-low-stock">${p.stock} pzas</span></div>`).join('')}
        </section>
      ` : ''}

      <section class="card-panel">
        <h3 style="margin-top:0;">Próximos Eventos</h3>
        ${myVisibleEvents.length === 0 ? '<p style="color:var(--text-muted); font-size:13px;">No hay eventos próximos.</p>' : myVisibleEvents.map(ev => `
          <div class="event-countdown-box"><strong>📅 ${ev.titulo}</strong> (${fmtDate(ev.fecha_evento)})<div data-event-target="${ev.fecha_evento}"></div></div>
        `).join('')}
      </section>
    `;

    const goRenta = document.getElementById('goToRentaBtn');
    if (goRenta) goRenta.onclick = () => { setActiveTab('renta'); renderShell(); };
  }
  startEventCountdowns();
};

// ==========================================
// 4. MURO COMUNITARIO (HORNO PARA PAN)
// ==========================================
const renderMuro = async (container) => {
  clearCountdownTimer();
  const [{ data: anuncios }, { data: reacciones }, { data: comentarios }, { data: emps }] = await Promise.all([
    supabase.from('muro_anuncios').select('*').order('creado_el', { ascending: false }),
    supabase.from('muro_reacciones').select('*'),
    supabase.from('muro_comentarios').select('*').order('creado_el', { ascending: true }),
    supabase.from('emprendedores').select('id, nombre_marca, estado').eq('estado', 'activo').order('nombre_marca')
  ]);

  const myName = state.role === 'emprendedor' ? state.profile.nombre_marca : state.profile.nombre;
  const activeEmps = emps || [];
  const visibleAnuncios = (anuncios || []).filter(a => {
    if (isAdmin()) return true;
    const excluidos = Array.isArray(a.excluidos) ? a.excluidos : [];
    return !excluidos.includes(state.user.id);
  });

  container.innerHTML = `
    ${isAdmin() ? `
      <section class="card-panel">
        <h3 style="margin-top:0;">Publicar Anuncio o Evento (Solo Betty / Admin)</h3>
        <form id="muroForm">
          <input type="text" id="muroTitulo" class="form-input" placeholder="Título del anuncio o evento" required style="margin-bottom:8px;" />
          <textarea id="muroMsg" class="form-input" rows="3" placeholder="Escribe el aviso..." required style="margin-bottom:8px;"></textarea>
          <div style="background:var(--bg-soft); border:1px solid var(--border-color); border-radius:8px; padding:10px; margin-bottom:10px;">
            <label style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:600; cursor:pointer;">
              <input type="checkbox" id="muroEsEvento" /> Programar como Evento (cuenta regresiva)
            </label>
            <div id="muroEventoWrap" style="display:none; margin-top:8px;">
              <input type="datetime-local" id="muroFechaEvento" class="form-input" />
            </div>
          </div>
          <div style="background:var(--bg-soft); border:1px solid var(--border-color); border-radius:8px; padding:10px; margin-bottom:10px;">
            <div style="font-size:12px; font-weight:700; margin-bottom:6px;">Excluir emprendimientos (NO verán esta publicación):</div>
            <div style="display:flex; flex-wrap:wrap; gap:6px;">
              ${activeEmps.map(emp => `<label style="font-size:12px; background:var(--bg-card); border:1px solid var(--border-color); border-radius:6px; padding:4px 8px;"><input type="checkbox" class="muro-excl-chk" value="${emp.id}" /> ${emp.nombre_marca}</label>`).join('')}
            </div>
          </div>
          <button type="submit" class="btn">Publicar en el Horno</button>
        </form>
      </section>
    ` : ''}

    <div class="bakery-oven">
      <div class="oven-control-panel">
        <div class="oven-knob-wrap"><div class="oven-knob"></div><span class="oven-knob-lbl">Temp</span></div>
        <div class="oven-knob-wrap"><div class="oven-knob"></div><span class="oven-knob-lbl">Modo</span></div>
        <div class="oven-knob-wrap"><div class="oven-knob"></div><span class="oven-knob-lbl">Timer</span></div>
      </div>
      <div class="oven-window">
        ${visibleAnuncios.length === 0 ? '<p style="color:#fff; text-align:center;">El horno está vacío por ahora.</p>' : visibleAnuncios.map(a => {
          const reacts = (reacciones || []).filter(r => r.anuncio_id === a.id);
          const myReact = reacts.find(r => r.usuario_id === state.user.id);
          const coms = (comentarios || []).filter(c => c.anuncio_id === a.id);
          return `
            <div class="card-panel">
              <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">
                <div>
                  <strong style="font-size:15px;">${a.es_evento ? '📅 ' : ''}${a.titulo}</strong><br>
                  <small style="color:var(--text-muted);">Publicado: ${fmtDate(a.creado_el)}</small>
                </div>
                ${isAdmin() ? `<button class="btn del-post-btn" data-id="${a.id}" data-titulo="${String(a.titulo).replace(/"/g, '&quot;')}" style="background:#e53e3e; padding:4px 10px; font-size:11px;">Eliminar</button>` : ''}
              </div>
              ${a.es_evento && a.fecha_evento ? `<div class="event-countdown-box"><div style="font-size:12px; font-weight:700;">Evento: ${fmtDate(a.fecha_evento)}</div><div data-event-target="${a.fecha_evento}"></div></div>` : ''}
              <p style="margin:10px 0; font-size:14px;">${a.mensaje}</p>
              <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
                <button class="btn btn-secondary react-btn" data-id="${a.id}" data-tipo="like" style="padding:4px 10px; font-size:12px; ${myReact?.tipo === 'like' ? 'border-color:var(--accent);' : ''}">👍 ${reacts.filter(r => r.tipo === 'like').length}</button>
                <button class="btn btn-secondary react-btn" data-id="${a.id}" data-tipo="love" style="padding:4px 10px; font-size:12px; ${myReact?.tipo === 'love' ? 'border-color:var(--accent);' : ''}">❤️ ${reacts.filter(r => r.tipo === 'love').length}</button>
                <button class="btn btn-secondary react-btn" data-id="${a.id}" data-tipo="enterado" style="padding:4px 10px; font-size:12px; ${myReact?.tipo === 'enterado' ? 'border-color:var(--accent);' : ''}">✅ Enterado ${reacts.filter(r => r.tipo === 'enterado').length}</button>
              </div>
              <div style="background:var(--bg-soft); border-radius:8px; padding:10px;">
                ${coms.map(c => `<div style="font-size:13px; margin-bottom:6px; border-bottom:1px solid var(--border-color); padding-bottom:4px;"><div style="display:flex; justify-content:space-between;"><strong>${c.nombre_mostrar}</strong><small style="color:var(--text-muted); font-size:11px;">${fmtDate(c.creado_el)}</small></div><div>${c.comentario}</div></div>`).join('')}
                <form class="com-form" data-id="${a.id}" style="display:flex; gap:6px; margin-top:6px;">
                  <input type="text" class="form-input com-input" placeholder="Comentar como ${myName}..." required />
                  <button type="submit" class="btn" style="padding:6px 12px;">Enviar</button>
                </form>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;

  startEventCountdowns();

  if (isAdmin()) {
    const chkEv = document.getElementById('muroEsEvento');
    const wrapEv = document.getElementById('muroEventoWrap');
    const inpFechaEv = document.getElementById('muroFechaEvento');
    chkEv.onchange = () => { wrapEv.style.display = chkEv.checked ? 'block' : 'none'; inpFechaEv.required = chkEv.checked; };

    document.getElementById('muroForm').onsubmit = async (e) => {
      e.preventDefault();
      const excluidos = Array.from(document.querySelectorAll('.muro-excl-chk:checked')).map(c => c.value);
      const { error } = await supabase.from('muro_anuncios').insert({
        autor_id: state.user.id,
        autor_nombre: myName,
        titulo: document.getElementById('muroTitulo').value.trim(),
        mensaje: document.getElementById('muroMsg').value.trim(),
        es_evento: chkEv.checked,
        fecha_evento: chkEv.checked ? new Date(inpFechaEv.value).toISOString() : null,
        excluidos
      });
      if (error) return alert('Error al publicar: ' + error.message);
      await renderMuro(container);
    };

    container.querySelectorAll('.del-post-btn').forEach(btn => {
      btn.onclick = () => showDoubleConfirm({
        title: 'Eliminar publicación',
        message: `¿Seguro que quieres eliminar "${btn.dataset.titulo}"?`,
        warning: 'Se borrarán reacciones y comentarios asociados.',
        onConfirm: async () => {
          await supabase.from('muro_anuncios').delete().eq('id', btn.dataset.id);
          await renderMuro(container);
        }
      });
    });
  }

  container.querySelectorAll('.react-btn').forEach(btn => {
    btn.onclick = async () => {
      await supabase.from('muro_reacciones').upsert({ anuncio_id: btn.dataset.id, usuario_id: state.user.id, tipo: btn.dataset.tipo }, { onConflict: 'anuncio_id,usuario_id' });
      renderMuro(container);
    };
  });
  container.querySelectorAll('.com-form').forEach(form => {
    form.onsubmit = async (e) => {
      e.preventDefault();
      await supabase.from('muro_comentarios').insert({ anuncio_id: form.dataset.id, usuario_id: state.user.id, nombre_mostrar: myName, comentario: form.querySelector('.com-input').value.trim() });
      renderMuro(container);
    };
  });
};

// ==========================================
// 5. MENSAJES INTERNOS EN TIEMPO REAL
// ==========================================
const renderMensajes = async (container) => {
  const [{ data: staff }, { data: emps }, { data: unreadRows }] = await Promise.all([
    supabase.from('perfiles_harus').select('id, nombre, rol'),
    supabase.from('emprendedores').select('id, nombre_marca').eq('estado', 'activo'),
    supabase.from('mensajes_internos').select('remitente_id').eq('destinatario_id', state.user.id).eq('leido', false)
  ]);

  const unreadBySender = {};
  (unreadRows || []).forEach(r => {
    unreadBySender[r.remitente_id] = (unreadBySender[r.remitente_id] || 0) + 1;
  });

  const contacts = [
    ...(staff || []).filter(s => s.rol !== 'empleado').map(s => ({ id: s.id, label: `${s.nombre} (Haruss)`, unread: unreadBySender[s.id] || 0 })),
    ...(emps || []).map(e => ({ id: e.id, label: e.nombre_marca, unread: unreadBySender[e.id] || 0 }))
  ]
    .filter(c => c.id !== state.user.id)
    .sort((a, b) => b.unread - a.unread || a.label.localeCompare(b.label));

  if (!state.selectedChatUser || !contacts.some(c => c.id === state.selectedChatUser)) {
    state.selectedChatUser = contacts[0]?.id || null;
  }
  if (state.selectedChatUser) localStorage.setItem('haruss_chat_user', state.selectedChatUser);

  let msgs = [];
  if (state.selectedChatUser) {
    await supabase.from('mensajes_internos').update({ leido: true }).eq('remitente_id', state.selectedChatUser).eq('destinatario_id', state.user.id).eq('leido', false);
    const { data, error: mErr } = await supabase
      .from('mensajes_internos')
      .select('*')
      .or(`and(remitente_id.eq.${state.user.id},destinatario_id.eq.${state.selectedChatUser}),and(remitente_id.eq.${state.selectedChatUser},destinatario_id.eq.${state.user.id})`)
      .order('creado_el', { ascending: true });
    if (mErr) alert('Error al cargar mensajes: ' + mErr.message);
    msgs = data || [];
  }

  const withUnread = contacts.filter(c => c.unread > 0);

  container.innerHTML = `
    <section class="card-panel">
      <h3 style="margin-top:0;">Mensajes Internos (En vivo)</h3>
      ${withUnread.length > 0 ? `
        <div style="background:var(--accent-soft); border:1px solid var(--accent); border-radius:8px; padding:10px; margin-bottom:10px;">
          <div style="font-size:12px; font-weight:700; margin-bottom:6px;">Mensajes sin leer de:</div>
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            ${withUnread.map(c => `<button type="button" class="btn quick-chat-btn" data-id="${c.id}" style="padding:4px 10px; font-size:12px;">${c.label} (${c.unread})</button>`).join('')}
          </div>
        </div>
      ` : ''}
      <div class="form-group">
        <select id="chatSelect" class="form-input">
          ${contacts.map(c => `<option value="${c.id}" ${c.id === state.selectedChatUser ? 'selected' : ''}>${c.unread > 0 ? `🔔 (${c.unread}) ` : ''}${c.label}</option>`).join('')}
        </select>
      </div>
      <div id="chatBox" style="border:1px solid var(--border-color); border-radius:10px; padding:12px; height:280px; overflow-y:auto; background:var(--bg-soft); margin-bottom:10px;">
        ${msgs.map(m => `<div style="text-align:${m.remitente_id === state.user.id ? 'right' : 'left'}; margin-bottom:8px;"><span style="display:inline-block; padding:8px 12px; border-radius:10px; font-size:13px; background:${m.remitente_id === state.user.id ? 'var(--accent-soft)' : 'var(--bg-card)'}; border:1px solid var(--border-color);">${m.mensaje}</span><br><small style="font-size:10px; color:var(--text-muted);">${fmtDate(m.creado_el)}</small></div>`).join('') || '<p style="color:var(--text-muted);">Inicia la conversación.</p>'}
      </div>
      <form id="chatForm" style="display:flex; gap:8px;">
        <input type="text" id="chatInput" class="form-input" placeholder="Escribe tu mensaje..." required />
        <button type="submit" class="btn">Enviar</button>
      </form>
    </section>
  `;

  const chatBox = document.getElementById('chatBox');
  if (chatBox) chatBox.scrollTop = chatBox.scrollHeight;

  container.querySelectorAll('.quick-chat-btn').forEach(btn => {
    btn.onclick = () => { state.selectedChatUser = btn.dataset.id; localStorage.setItem('haruss_chat_user', btn.dataset.id); renderShell(); };
  });
  document.getElementById('chatSelect').onchange = (e) => { state.selectedChatUser = e.target.value; localStorage.setItem('haruss_chat_user', e.target.value); renderShell(); };
  document.getElementById('chatForm').onsubmit = async (e) => {
    e.preventDefault();
    const texto = document.getElementById('chatInput').value.trim();
    if (!texto) return;
    const { error } = await supabase.from('mensajes_internos').insert({
      remitente_id: state.user.id,
      destinatario_id: state.selectedChatUser,
      mensaje: texto,
      leido: false
    });
    if (error) return alert('Error al enviar mensaje: ' + error.message);
    renderMensajes(container);
  };
};

// ==========================================
// 6. MAPA DE RACKS
// ==========================================
const renderMapa = async (container) => {
  const [{ data: cfg }, { data: slots }, { data: emps }] = await Promise.all([
    supabase.from('config_showroom').select('*').eq('id', 1).maybeSingle(),
    supabase.from('racks_espacios').select('*'),
    supabase.from('emprendedores').select('id, nombre_marca, estado').order('nombre_marca')
  ]);
  const activeEmps = (emps || []).filter(e => (e.estado || '').toLowerCase() === 'activo');
  const leftCount = Number(cfg?.racks_izquierda ?? 0);
  const rightCount = Number(cfg?.racks_derecha ?? 0);
  const empMap = Object.fromEntries(activeEmps.map(e => [e.id, e]));
  const buildRackMini = (lado, num) => {
    const occ = (slots || []).filter(s => s.lado === lado && Number(s.numero_rack) === num && s.emprendedor_id).length;
    return `<div class="rack-mini ${occ === 5 ? 'full' : occ > 0 ? 'partial' : ''}" data-lado="${lado}" data-num="${num}">Rack ${num}<br><small>${occ === 5 ? 'LLENO (5/5)' : `${5 - occ} libres`}</small></div>`;
  };
  container.innerHTML = `
    <section class="card-panel">
      <h3 style="margin-top:0;">Mapa del Showroom (Bandejas)</h3>
      ${isAdmin() ? `<form id="cfgRacksForm" style="display:flex; gap:10px; flex-wrap:wrap; margin-bottom:14px;"><input type="number" id="numLeft" class="form-input" style="width:150px;" min="0" value="${leftCount}" required /><input type="number" id="numRight" class="form-input" style="width:150px;" min="0" value="${rightCount}" required /><button type="submit" class="btn">Actualizar Racks</button></form>` : ''}
      <div class="showroom-floor">
        <div class="floor-label">MOSTRADOR</div>
        <div class="floor-middle">
          <div class="rack-col">${Array.from({ length: leftCount }, (_, i) => buildRackMini('izquierda', i + 1)).join('')}</div>
          <div class="rack-col">${Array.from({ length: rightCount }, (_, i) => buildRackMini('derecha', i + 1)).join('')}</div>
        </div>
        <div class="floor-label">ENTRADA</div>
      </div>
    </section>
  `;
  if (isAdmin()) {
    document.getElementById('cfgRacksForm').onsubmit = async (e) => {
      e.preventDefault();
      const { error } = await supabase.from('config_showroom').upsert({ id: 1, racks_izquierda: parseInt(document.getElementById('numLeft').value, 10) || 0, racks_derecha: parseInt(document.getElementById('numRight').value, 10) || 0 }, { onConflict: 'id' });
      if (error) return alert('Error: ' + error.message);
      await renderMapa(container);
    };
  }
  container.querySelectorAll('.rack-mini').forEach(el => {
    el.onclick = () => openRackFrontModal(el.dataset.lado, parseInt(el.dataset.num, 10), activeEmps, empMap, container);
  });
};

const openRackFrontModal = async (lado, num, emps, empMap, parentContainer) => {
  const { data: freshSlots } = await supabase.from('racks_espacios').select('*').eq('lado', lado).eq('numero_rack', num);
  const slots = freshSlots || [];
  const modal = document.createElement('div');
  modal.className = 'modal-bg';
  modal.innerHTML = `
    <div class="modal-card">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;"><h3 style="margin:0;">Rack ${num} (${lado})</h3><button id="closeRackModal" class="btn btn-secondary" style="padding:4px 10px;">X</button></div>
      <datalist id="empsList">${emps.map(e => `<option value="${e.nombre_marca}"></option>`).join('')}</datalist>
      <div class="rack-front-view">${[1, 2, 3, 4, 5].map(nivel => {
        const s = slots.find(x => Number(x.nivel) === nivel);
        const emp = s?.emprendedor_id ? empMap[s.emprendedor_id] : null;
        return `<div class="rack-level-box"><div><strong>Espacio ${nivel}</strong><br><small>${emp ? emp.nombre_marca : 'Disponible'}</small></div>${isAdmin() ? `<input list="empsList" class="form-input rack-assign-input" data-nivel="${nivel}" style="width:170px;" value="${emp ? emp.nombre_marca : ''}" placeholder="Buscar marca..." />` : ''}</div>`;
      }).join('')}</div>
      ${isAdmin() ? `<button id="saveRackBtn" class="btn" style="width:100%; margin-top:12px;">Guardar Espacios</button>` : ''}
    </div>
  `;
  document.body.appendChild(modal);
  document.getElementById('closeRackModal').onclick = () => modal.remove();
  if (isAdmin()) {
    document.getElementById('saveRackBtn').onclick = async () => {
      const rows = Array.from(modal.querySelectorAll('.rack-assign-input')).map(inp => {
        const val = inp.value.trim();
        const found = emps.find(e => e.nombre_marca.toLowerCase() === val.toLowerCase());
        return { lado, numero_rack: num, nivel: parseInt(inp.dataset.nivel, 10), emprendedor_id: found ? found.id : null };
      });
      const { error } = await supabase.from('racks_espacios').upsert(rows, { onConflict: 'lado,numero_rack,nivel' });
      if (error) return alert('Error: ' + error.message);
      await logAudit('Racks', `Actualizó Rack ${num} (${lado})`);
      modal.remove();
      await renderMapa(parentContainer);
    };
  }
};

// ==========================================
// 7. STOCK (BUSCADOR, FILTRO, EDITAR/RETIRAR + MOTIVO)
// ==========================================
const renderStock = async (container) => {
  const [{ data: emps }, { data: allPendingMoves }] = await Promise.all([
    supabase.from('emprendedores').select('id, nombre_marca').eq('estado', 'activo').order('nombre_marca'),
    supabase.from('movimientos_stock').select('emprendedor_id, estado').in('estado', ['pendiente', 'pendiente_admin', 'pendiente_emprendedor'])
  ]);

  const pendingByEmp = {};
  (allPendingMoves || []).forEach(m => {
    if (isAdmin() && ['pendiente', 'pendiente_admin'].includes(m.estado)) {
      pendingByEmp[m.emprendedor_id] = (pendingByEmp[m.emprendedor_id] || 0) + 1;
    } else if (!isAdmin() && m.emprendedor_id === state.user.id && m.estado === 'pendiente_emprendedor') {
      pendingByEmp[m.emprendedor_id] = (pendingByEmp[m.emprendedor_id] || 0) + 1;
    }
  });

  const empsWithBadges = (emps || []).map(e => ({ ...e, pending: pendingByEmp[e.id] || 0 }))
    .sort((a, b) => b.pending - a.pending || a.nombre_marca.localeCompare(b.nombre_marca));

  const selectedEmpId = isAdmin()
    ? (state.selectedStockEmpId && empsWithBadges.some(e => e.id === state.selectedStockEmpId) ? state.selectedStockEmpId : (empsWithBadges[0]?.id || null))
    : state.user.id;
  state.selectedStockEmpId = selectedEmpId;
  if (selectedEmpId) localStorage.setItem('haruss_stock_emp', selectedEmpId);

  const empsWithPending = empsWithBadges.filter(e => e.pending > 0);
  let searchText = '';
  let onlyInStock = false;

  const renderInner = async (empId) => {
    state.selectedStockEmpId = empId;
    if (empId) localStorage.setItem('haruss_stock_emp', empId);
    const [{ data: prods }, { data: moves }] = await Promise.all([
      empId ? supabase.from('productos_showroom').select('*').eq('emprendedor_id', empId).order('nombre') : { data: [] },
      empId ? supabase.from('movimientos_stock').select('*').eq('emprendedor_id', empId).order('solicitado_el', { ascending: false }) : { data: [] }
    ]);

    const filteredProds = (prods || []).filter(p => {
      if (onlyInStock && Number(p.stock) <= 0) return false;
      if (searchText) {
        const q = searchText.toLowerCase();
        return (p.nombre || '').toLowerCase().includes(q) || (p.descripcion || '').toLowerCase().includes(q);
      }
      return true;
    });

    const bodyEl = document.getElementById('stockBody');
    bodyEl.innerHTML = `
      ${state.role === 'emprendedor' ? `
        <div class="card-panel">
          <h4 style="margin-top:0;">Solicitar Ingreso de Stock</h4>
          <form id="newProdForm" style="display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:8px;">
            <input type="text" id="npNombre" class="form-input" placeholder="Producto" required />
            <input type="number" step="0.01" id="npPrecio" class="form-input" placeholder="Precio ($)" required />
            <input type="number" id="npCant" class="form-input" placeholder="Cantidad" required min="1" />
            <input type="text" id="npDesc" class="form-input" placeholder="Descripción" />
            <button type="submit" class="btn">Solicitar</button>
          </form>
        </div>` : ''}

      <div class="card-panel">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
          <h4 style="margin:0;">Productos en Showroom (${filteredProds.length})</h4>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <input type="text" id="stockSearchInp" class="form-input" placeholder="Buscar producto..." value="${searchText}" style="width:170px; padding:6px 10px;" />
            <label style="font-size:12px; display:flex; align-items:center; gap:4px; cursor:pointer;">
              <input type="checkbox" id="stockOnlyChk" ${onlyInStock ? 'checked' : ''} /> Solo con stock
            </label>
          </div>
        </div>
        ${filteredProds.map(p => `
          <div class="receipt-row" style="flex-wrap:wrap; gap:8px;">
            <div>
              <strong>${p.nombre}</strong> ${Number(p.stock) < 3 ? `<span class="badge-low-stock">Stock bajo</span>` : ''}<br>
              <small style="color:var(--text-muted);">${p.descripcion || '-'} · ${fmtMoney(p.precio)}</small>
            </div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <strong>${p.stock} pzas</strong>
              <button class="btn btn-secondary edit-prod-btn" data-id="${p.id}" style="padding:4px 10px; font-size:12px;">Editar</button>
              <button class="btn ret-prod-btn" data-id="${p.id}" data-nombre="${String(p.nombre).replace(/"/g, '&quot;')}" data-stock="${p.stock}" style="background:#e53e3e; padding:4px 10px; font-size:12px;">Retirar</button>
            </div>
          </div>
        `).join('') || '<p style="color:var(--text-muted);">Sin productos que coincidan.</p>'}
      </div>

      <div class="card-panel">
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px; align-items:center;">
          <h4 style="margin:0;">Historial de Movimientos</h4>
          <button id="expStkBtn" class="btn btn-secondary">Descargar Excel</button>
        </div>
        <div style="margin-top:10px;">
          ${(moves || []).map(m => {
            const needAdminApp = isAdmin() && ['pendiente', 'pendiente_admin'].includes(m.estado);
            const needEmpApp = state.role === 'emprendedor' && m.estado === 'pendiente_emprendedor';
            const tipoLabel = m.tipo === 'retiro' ? 'RETIRO' : m.tipo === 'edicion' ? 'EDICIÓN' : 'INGRESO';
            const d = m.datos_nuevos || {};
            const detalle = m.tipo === 'edicion'
              ? `${d.nombre || 'Producto'} · ${fmtMoney(d.precio)} · ${d.stock ?? 0} pzas`
              : `${d.nombre || 'Producto'} (${m.cantidad_cambio > 0 ? '+' : ''}${m.cantidad_cambio})${d.motivo ? ` · Nota: ${d.motivo}` : ''}`;
            return `
              <div class="receipt-row" style="border-left-color:${(needAdminApp || needEmpApp) ? '#f6ad55' : (m.estado === 'aprobado' ? '#2f855a' : '#cbd5e0')};">
                <div>
                  <strong>${tipoLabel}</strong> · ${detalle}<br>
                  <small style="color:var(--text-muted);">${fmtDate(m.solicitado_el)} · <strong>${m.estado}</strong>${m.motivo_rechazo ? ` · Motivo rechazo: ${m.motivo_rechazo}` : ''}</small>
                </div>
                ${(needAdminApp || needEmpApp) ? `
                  <div style="display:flex; gap:6px;">
                    <button class="btn app-move-btn" data-id="${m.id}">Aprobar</button>
                    <button class="btn btn-secondary rej-move-btn" data-id="${m.id}">Rechazar</button>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('') || '<p style="color:var(--text-muted);">Sin movimientos.</p>'}
        </div>
      </div>
    `;

    const sInp = document.getElementById('stockSearchInp');
    if (sInp) {
      sInp.oninput = (e) => { searchText = e.target.value; renderInner(empId); };
      sInp.focus();
      sInp.setSelectionRange(sInp.value.length, sInp.value.length);
    }
    const oChk = document.getElementById('stockOnlyChk');
    if (oChk) oChk.onchange = (e) => { onlyInStock = e.target.checked; renderInner(empId); };

    const npForm = document.getElementById('newProdForm');
    if (npForm) {
      npForm.onsubmit = async (e) => {
        e.preventDefault();
        const cant = parseInt(document.getElementById('npCant').value, 10);
        const nombreP = document.getElementById('npNombre').value.trim();
        const { error } = await supabase.from('movimientos_stock').insert({
          emprendedor_id: state.user.id,
          tipo: 'ingreso',
          cantidad_cambio: cant,
          datos_nuevos: {
            nombre: nombreP,
            precio: parseFloat(document.getElementById('npPrecio').value),
            stock: cant,
            descripcion: document.getElementById('npDesc').value.trim()
          },
          estado: 'pendiente'
        });
        if (error) return alert('Error al enviar solicitud de stock: ' + error.message);
        await logAudit('Solicitud ingreso stock', `Solicitó +${cant} de ${nombreP}`);
        showToast('Solicitud enviada', `Betty debe aprobar +${cant} de ${nombreP}.`);
        await renderInner(empId);
      };
    }

    bodyEl.querySelectorAll('.edit-prod-btn').forEach(btn => {
      btn.onclick = () => {
        const prod = (prods || []).find(x => x.id === btn.dataset.id);
        if (!prod) return;
        const modal = document.createElement('div');
        modal.className = 'modal-bg';
        modal.innerHTML = `
          <div class="modal-card" style="max-width:420px;">
            <h3 style="margin-top:0;">Editar producto</h3>
            <p style="font-size:12px; color:var(--text-muted);">Se enviará para aprobación de ${isAdmin() ? 'el emprendedor' : 'Betty'}.</p>
            <form id="editProdForm">
              <div class="form-group"><label>Nombre</label><input type="text" id="epNombre" class="form-input" value="${String(prod.nombre).replace(/"/g, '&quot;')}" required /></div>
              <div class="form-group"><label>Precio ($)</label><input type="number" step="0.01" id="epPrecio" class="form-input" value="${prod.precio}" required /></div>
              <div class="form-group"><label>Stock (piezas)</label><input type="number" id="epStock" class="form-input" min="0" value="${prod.stock}" required /></div>
              <div class="form-group"><label>Descripción</label><input type="text" id="epDesc" class="form-input" value="${String(prod.descripcion || '').replace(/"/g, '&quot;')}" /></div>
              <div style="display:flex; gap:8px;">
                <button type="submit" class="btn" style="flex:1;">Enviar cambio</button>
                <button type="button" id="cancelEP" class="btn btn-secondary">Cancelar</button>
              </div>
            </form>
          </div>
        `;
        document.body.appendChild(modal);
        modal.querySelector('#cancelEP').onclick = () => modal.remove();
        modal.querySelector('#editProdForm').onsubmit = async (e) => {
          e.preventDefault();
          const newStock = parseInt(modal.querySelector('#epStock').value, 10);
          const estadoInicial = isAdmin() ? 'pendiente_emprendedor' : 'pendiente';
          const { error } = await supabase.from('movimientos_stock').insert({
            emprendedor_id: empId,
            producto_id: prod.id,
            tipo: 'edicion',
            cantidad_cambio: newStock - Number(prod.stock || 0),
            datos_nuevos: {
              nombre: modal.querySelector('#epNombre').value.trim(),
              precio: parseFloat(modal.querySelector('#epPrecio').value),
              stock: newStock,
              descripcion: modal.querySelector('#epDesc').value.trim()
            },
            estado: estadoInicial
          });
          if (error) return alert('Error al solicitar edición: ' + error.message);
          await logAudit('Solicitud edición stock', `Editó ${prod.nombre}`);
          showToast('Edición enviada', 'Pendiente de aprobación mutua.');
          modal.remove();
          await renderShell();
        };
      };
    });

    bodyEl.querySelectorAll('.ret-prod-btn').forEach(btn => {
      btn.onclick = () => {
        const motivo = prompt(`Motivo del retiro de "${btn.dataset.nombre}" (ej. bazar, empaque dañado):`) || 'Retiro solicitado';
        showDoubleConfirm({
          title: 'Solicitar retiro de producto',
          message: `¿Seguro que deseas retirar "${btn.dataset.nombre}" (${btn.dataset.stock} pzas)?`,
          warning: `Motivo: ${motivo}. Requiere aprobación de ${isAdmin() ? 'el emprendedor' : 'Betty'}.`,
          confirmLabel: 'Sí, solicitar retiro',
          onConfirm: async () => {
            const estadoInicial = isAdmin() ? 'pendiente_emprendedor' : 'pendiente';
            const { error } = await supabase.from('movimientos_stock').insert({
              emprendedor_id: empId,
              producto_id: btn.dataset.id,
              tipo: 'retiro',
              cantidad_cambio: -parseInt(btn.dataset.stock || '0', 10),
              datos_nuevos: { nombre: btn.dataset.nombre, stock: 0, motivo },
              estado: estadoInicial
            });
            if (error) return alert('Error al solicitar retiro: ' + error.message);
            await logAudit('Solicitud retiro stock', `Solicitó retiro de ${btn.dataset.nombre}: ${motivo}`);
            showToast('Retiro enviado', 'Pendiente de aprobación mutua.');
            await renderShell();
          }
        });
      };
    });

    bodyEl.querySelectorAll('.app-move-btn').forEach(btn => {
      btn.onclick = async () => {
        const move = (moves || []).find(x => x.id === btn.dataset.id);
        const d = move.datos_nuevos || {};
        if (move.tipo === 'ingreso' && !move.producto_id) {
          const { error: insErr } = await supabase.from('productos_showroom').insert({
            emprendedor_id: move.emprendedor_id, nombre: d.nombre, precio: d.precio, stock: d.stock, descripcion: d.descripcion || ''
          });
          if (insErr) return alert('Error al agregar producto: ' + insErr.message);
        } else if (move.tipo === 'edicion' && move.producto_id) {
          const { error: editErr } = await supabase.from('productos_showroom').update({
            nombre: d.nombre, precio: d.precio, stock: d.stock, descripcion: d.descripcion || ''
          }).eq('id', move.producto_id);
          if (editErr) return alert('Error al actualizar producto: ' + editErr.message);
        } else if (move.tipo === 'retiro' && move.producto_id) {
          const { error: delErr } = await supabase.from('productos_showroom').delete().eq('id', move.producto_id);
          if (delErr) return alert('Error al retirar producto: ' + delErr.message);
        }
        const { error: updErr } = await supabase.from('movimientos_stock').update({ estado: 'aprobado', resuelto_el: new Date().toISOString() }).eq('id', move.id);
        if (updErr) return alert('Error al aprobar movimiento: ' + updErr.message);
        await logAudit('Movimiento aprobado', `${move.tipo.toUpperCase()} de ${d.nombre || 'Producto'}`);
        renderShell();
      };
    });

    bodyEl.querySelectorAll('.rej-move-btn').forEach(btn => {
      btn.onclick = async () => {
        const motivo = prompt('Motivo obligatorio del rechazo:');
        if (!motivo || !motivo.trim()) return alert('Debes escribir un motivo para rechazar.');
        const { error } = await supabase.from('movimientos_stock').update({ estado: 'rechazado', motivo_rechazo: motivo.trim(), resuelto_el: new Date().toISOString() }).eq('id', btn.dataset.id);
        if (error) return alert('Error al rechazar: ' + error.message);
        await logAudit('Movimiento rechazado', motivo.trim());
        renderShell();
      };
    });
    document.getElementById('expStkBtn').onclick = () => exportToExcel(moves || [], 'Movimientos_Stock_Haruss.xlsx');
  };

  container.innerHTML = `
    <div class="card-panel">
      <h3 style="margin-top:0;">Stock e Inventario</h3>
      ${isAdmin() && empsWithPending.length > 0 ? `
        <div style="background:var(--accent-soft); border:1px solid var(--accent); border-radius:8px; padding:10px; margin-bottom:10px;">
          <div style="font-size:12px; font-weight:700; margin-bottom:6px;">Emprendimientos con solicitudes pendientes:</div>
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            ${empsWithPending.map(e => `<button type="button" class="btn quick-stock-btn" data-id="${e.id}" style="padding:4px 10px; font-size:12px;">🔔 ${e.nombre_marca} (${e.pending})</button>`).join('')}
          </div>
        </div>
      ` : ''}
      ${isAdmin() ? `
        <select id="stockEmpSelect" class="form-input">
          ${empsWithBadges.map(e => `<option value="${e.id}" ${e.id === selectedEmpId ? 'selected' : ''}>${e.pending > 0 ? `🔔 (${e.pending}) ` : ''}${e.nombre_marca}</option>`).join('')}
        </select>
      ` : ''}
    </div>
    <div id="stockBody"></div>
  `;

  container.querySelectorAll('.quick-stock-btn').forEach(btn => {
    btn.onclick = () => { document.getElementById('stockEmpSelect').value = btn.dataset.id; renderInner(btn.dataset.id); };
  });
  if (isAdmin() && document.getElementById('stockEmpSelect')) {
    document.getElementById('stockEmpSelect').onchange = (e) => renderInner(e.target.value);
  }
  await renderInner(selectedEmpId);
};

// ==========================================
// 8. VENTAS Y CORTES (KEVIN SOLO VE REGISTRAR VENTA)
// ==========================================
const renderVentas = async (container) => {
  const { data: emps } = await supabase.from('emprendedores').select('id, nombre_marca').eq('estado', 'activo').order('nombre_marca');
  const empMap = Object.fromEntries((emps || []).map(e => [e.id, e.nombre_marca]));
  const filterEmpId = isStaff() ? null : state.user.id;
  const isEmpleado = state.role === 'empleado';

  let sales = [];
  let cortes = [];
  if (!isEmpleado) {
    let sq = supabase.from('ventas_showroom').select('*').order('creado_el', { ascending: false });
    if (filterEmpId) sq = sq.eq('emprendedor_id', filterEmpId);
    const { data: sData } = await sq;
    sales = sData || [];

    let cq = supabase.from('cortes_showroom').select('*').order('creado_el', { ascending: false });
    if (filterEmpId) cq = cq.eq('emprendedor_id', filterEmpId);
    const { data: cData } = await cq;
    cortes = cData || [];
  }
  const todayISO = new Date().toISOString().slice(0, 10);

  container.innerHTML = `
    ${isStaff() ? `
      <section class="card-panel"><h3 style="margin-top:0;">Registrar Venta</h3>
        <form id="posForm" style="display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:8px;">
          <input list="posEmps" id="posEmpInput" class="form-input" placeholder="Emprendedor..." required /><datalist id="posEmps">${(emps || []).map(e => `<option value="${e.nombre_marca}"></option>`).join('')}</datalist>
          <select id="posProdSelect" class="form-input" required><option value="">Producto</option></select>
          <input type="number" id="posQty" class="form-input" min="1" value="1" required />
          <select id="posMetodo" class="form-input"><option value="efectivo">Efectivo</option><option value="transferencia">Transferencia</option><option value="tarjeta">Tarjeta</option></select>
          <input type="number" step="0.1" id="posComPct" class="form-input" placeholder="% Comisión" value="0" style="display:none;" />
          <button type="submit" class="btn">Registrar Venta</button>
        </form>
      </section>` : ''}

    ${!isEmpleado ? `
      <section class="card-panel">
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px; align-items:center;"><h3 style="margin:0;">Tickets de Ventas</h3><button id="expVentasBtn" class="btn btn-secondary">Descargar Excel</button></div>
        <div style="margin-top:10px;">
          ${sales.map(v => {
            const marca = empMap[v.emprendedor_id] || 'Marca';
            const resumen = `Haruss Cake - Ticket\nMarca: ${marca}\nProducto: ${v.producto_nombre} (x${v.cantidad})\nPago: ${String(v.metodo_pago).toUpperCase()}\nTotal: ${fmtMoney(v.total_cobrado)}\nFecha: ${fmtDate(v.creado_el)}`;
            return `
              <div class="receipt-row" style="flex-wrap:wrap; gap:8px;">
                <div><strong>${v.producto_nombre}</strong> (x${v.cantidad}) · ${String(v.metodo_pago).toUpperCase()} — <strong>${fmtMoney(v.total_cobrado)}</strong><br><small style="color:var(--text-muted);">${marca} · ${fmtDate(v.creado_el)}</small></div>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                  <button class="btn btn-secondary wa-btn" data-text="${encodeURIComponent(resumen)}" style="padding:4px 8px; font-size:11px;">WhatsApp</button>
                  ${isAdmin() ? `<button class="btn del-venta-btn" data-id="${v.id}" data-prod-id="${v.producto_id || ''}" data-prod-nombre="${String(v.producto_nombre).replace(/"/g, '&quot;')}" data-qty="${v.cantidad}" style="background:#e53e3e; padding:4px 10px; font-size:11px;">Eliminar</button>` : ''}
                </div>
              </div>
            `;
          }).join('') || '<p style="color:var(--text-muted);">Sin ventas.</p>'}
        </div>
      </section>

      <section class="card-panel">
        <h3 style="margin-top:0;">Cortes</h3>
        ${isAdmin() ? `<form id="corteNewForm" style="display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:8px; margin-bottom:12px;"><select id="corteEmp" class="form-input" required>${(emps || []).map(e => `<option value="${e.id}">${e.nombre_marca}</option>`).join('')}</select><input type="number" step="0.01" id="corteMonto" class="form-input" placeholder="Monto ($)" required /><input type="date" id="corteFecha" class="form-input" value="${todayISO}" required /><input type="text" id="corteNotas" class="form-input" placeholder="Notas" /><button type="submit" class="btn">Marcar Corte</button></form>` : ''}
        ${cortes.map(c => {
          const isPend = c.estado === 'pendiente_emprendedor';
          const marca = empMap[c.emprendedor_id] || 'Marca';
          const resumen = `Haruss Cake - Corte\nMarca: ${marca}\nMonto: ${fmtMoney(c.monto_total)}\nFecha: ${fmtOnlyDate(c.fecha_corte || c.creado_el)}\nEstado: ${isPend ? 'PENDIENTE' : 'APROBADO'}${c.notas ? `\nNotas: ${c.notas}` : ''}`;
          return `
            <div class="receipt-row" style="border-left-color:${isPend ? '#f6ad55' : '#2f855a'}; flex-wrap:wrap; gap:8px;">
              <div><strong>${marca}</strong> · ${fmtMoney(c.monto_total)}<br><small style="color:var(--text-muted);">Fecha corte: ${fmtOnlyDate(c.fecha_corte || c.creado_el)} · ${isPend ? 'PENDIENTE' : 'APROBADO'}</small></div>
              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button class="btn btn-secondary wa-btn" data-text="${encodeURIComponent(resumen)}" style="padding:4px 8px; font-size:11px;">WhatsApp</button>
                <button class="btn btn-secondary copy-btn" data-text="${encodeURIComponent(resumen)}" style="padding:4px 8px; font-size:11px;">Copiar</button>
                ${state.role === 'emprendedor' && isPend ? `<button class="btn app-corte-btn" data-id="${c.id}" data-marca="${marca}" data-monto="${fmtMoney(c.monto_total)}">Confirmar</button>` : ''}
                ${isAdmin() && isPend ? `<button class="btn del-corte-btn" data-id="${c.id}" data-marca="${marca}" data-monto="${fmtMoney(c.monto_total)}" style="background:#e53e3e; padding:4px 10px; font-size:11px;">Eliminar</button>` : ''}
              </div>
            </div>
          `;
        }).join('') || '<p style="color:var(--text-muted);">Sin cortes.</p>'}
      </section>
    ` : ''}
  `;

  container.querySelectorAll('.wa-btn').forEach(b => { b.onclick = () => shareWhatsApp(decodeURIComponent(b.dataset.text)); });
  container.querySelectorAll('.copy-btn').forEach(b => { b.onclick = () => copyText(decodeURIComponent(b.dataset.text)); });

  if (isStaff()) {
    let loadedProds = [];
    const empInp = document.getElementById('posEmpInput');
    const prodSel = document.getElementById('posProdSelect');
    const metSel = document.getElementById('posMetodo');
    const comInp = document.getElementById('posComPct');
    empInp.onchange = async () => {
      const f = (emps || []).find(e => e.nombre_marca.toLowerCase() === empInp.value.trim().toLowerCase());
      if (!f) return;
      const { data } = await supabase.from('productos_showroom').select('*').eq('emprendedor_id', f.id).gt('stock', 0);
      loadedProds = data || [];
      prodSel.innerHTML = loadedProds.map(p => `<option value="${p.id}">${p.nombre} — ${fmtMoney(p.precio)} (${p.stock})</option>`).join('') || '<option value="">Sin stock</option>';
    };
    metSel.onchange = () => { comInp.style.display = metSel.value === 'tarjeta' ? 'block' : 'none'; };
    document.getElementById('posForm').onsubmit = async (e) => {
      e.preventDefault();
      const emp = (emps || []).find(x => x.nombre_marca.toLowerCase() === empInp.value.trim().toLowerCase());
      const prod = loadedProds.find(p => p.id === prodSel.value);
      const qty = parseInt(document.getElementById('posQty').value, 10);
      if (!emp || !prod || qty > prod.stock) return alert('Revisa emprendedor, producto y stock.');
      const subtotal = prod.precio * qty;
      const pct = metSel.value === 'tarjeta' ? parseFloat(comInp.value || 0) : 0;
      const com = subtotal * (pct / 100);
      const { error } = await supabase.from('ventas_showroom').insert({ emprendedor_id: emp.id, producto_id: prod.id, producto_nombre: prod.nombre, cantidad: qty, precio_unitario: prod.precio, subtotal, metodo_pago: metSel.value, comision_tarjeta_pct: pct, comision_tarjeta_monto: com, total_cobrado: subtotal + com, registrado_por: state.profile.nombre });
      if (error) return alert('Error al registrar venta: ' + error.message);
      await supabase.from('productos_showroom').update({ stock: prod.stock - qty }).eq('id', prod.id);
      await logAudit('Venta registrada', `${emp.nombre_marca}: ${prod.nombre} x${qty} (${fmtMoney(subtotal + com)})`);
      showToast('Venta registrada', `${prod.nombre} (x${qty}) por ${fmtMoney(subtotal + com)}`);
      renderVentas(container);
    };
  }
  if (isAdmin()) {
    document.getElementById('corteNewForm').onsubmit = async (e) => {
      e.preventDefault();
      const empId = document.getElementById('corteEmp').value;
      const monto = parseFloat(document.getElementById('corteMonto').value);
      const { error } = await supabase.from('cortes_showroom').insert({ emprendedor_id: empId, monto_total: monto, fecha_corte: document.getElementById('corteFecha').value, notas: document.getElementById('corteNotas').value.trim() || null, estado: 'pendiente_emprendedor' });
      if (error) return alert('Error: ' + error.message);
      await logAudit('Corte creado', `${empMap[empId] || 'Marca'}: ${fmtMoney(monto)}`);
      renderShell();
    };
    container.querySelectorAll('.del-corte-btn').forEach(btn => {
      btn.onclick = () => showDoubleConfirm({ title: 'Eliminar corte', message: `¿Eliminar corte de "${btn.dataset.marca}" por ${btn.dataset.monto}?`, warning: 'Solo aplica a cortes pendientes.', onConfirm: async () => { await supabase.from('cortes_showroom').delete().eq('id', btn.dataset.id); await logAudit('Corte eliminado', `${btn.dataset.marca} (${btn.dataset.monto})`); renderShell(); } });
    });
    container.querySelectorAll('.del-venta-btn').forEach(btn => {
      btn.onclick = () => showDoubleConfirm({
        title: 'Eliminar venta',
        message: `¿Eliminar "${btn.dataset.prodNombre}" (x${btn.dataset.qty})?`,
        warning: `Se devolverán ${btn.dataset.qty} piezas al stock.`,
        onConfirm: async () => {
          if (btn.dataset.prodId) {
            const { data: prod } = await supabase.from('productos_showroom').select('stock').eq('id', btn.dataset.prodId).maybeSingle();
            if (prod) await supabase.from('productos_showroom').update({ stock: Number(prod.stock || 0) + parseInt(btn.dataset.qty, 10) }).eq('id', btn.dataset.prodId);
          }
          await supabase.from('ventas_showroom').delete().eq('id', btn.dataset.id);
          await logAudit('Venta eliminada', `${btn.dataset.prodNombre} x${btn.dataset.qty}`);
          renderVentas(container);
        }
      });
    });
  }
  container.querySelectorAll('.app-corte-btn').forEach(btn => {
    btn.onclick = async () => {
      await supabase.from('cortes_showroom').update({ estado: 'aprobado', aprobado_el: new Date().toISOString() }).eq('id', btn.dataset.id);
      await logAudit('Corte confirmado', `${btn.dataset.marca} (${btn.dataset.monto})`);
      renderShell();
    };
  });
  const expV = document.getElementById('expVentasBtn');
  if (expV) expV.onclick = () => exportToExcel(sales || [], 'Ventas_Haruss.xlsx');
};

// ==========================================
// 9. APARTADO: MI RENTA Y CONTRATO (EMPRENDEDOR)
// ==========================================
const renderRentaEmprendedor = async (container) => {
  const [{ data: meFresh }, { data: rentReqs }] = await Promise.all([
    supabase.from('emprendedores').select('*').eq('id', state.user.id).single(),
    supabase.from('solicitudes_renta').select('*').eq('emprendedor_id', state.user.id).order('creado_el', { ascending: false })
  ]);

  const me = meFresh || state.profile;
  const delay = calcRentDelayDays(me.dia_pago_renta, me.renta_pagada_mes);
  const pendientes = (rentReqs || []).filter(r => r.estado === 'pendiente_emprendedor');
  const historial = (rentReqs || []).filter(r => r.estado !== 'pendiente_emprendedor');

  container.innerHTML = `
    <section class="card-panel">
      <h3 style="margin-top:0;">Mi Renta y Contrato</h3>
      <div class="vitrina-grid" style="margin-bottom:14px;">
        <div class="vitrina-card">
          <div class="vitrina-label">Renta Mensual</div>
          <div class="vitrina-value">${fmtMoney(me.monto_renta)}</div>
        </div>
        <div class="vitrina-card">
          <div class="vitrina-label">Día de pago</div>
          <div class="vitrina-value">Día ${me.dia_pago_renta || '-'}</div>
        </div>
        <div class="vitrina-card">
          <div class="vitrina-label">Estado del mes</div>
          <div class="vitrina-value" style="font-size:18px; color:${me.renta_pagada_mes ? '#2f855a' : (delay > 0 ? '#e53e3e' : 'var(--accent)')};">
            ${me.renta_pagada_mes ? 'PAGADA' : (delay > 0 ? `Retraso (${delay}d)` : 'Al corriente')}
          </div>
        </div>
      </div>

      <div style="background:var(--bg-soft); border:1px solid var(--border-color); border-radius:10px; padding:12px;">
        <h4 style="margin:0 0 6px;">Mi Contrato</h4>
        ${me.contrato_url
          ? `<p style="font-size:13px; margin:0 0 8px;">Tu contrato firmado está disponible para consulta.</p>
             <a href="${me.contrato_url}" target="_blank" rel="noopener noreferrer" class="btn" style="display:inline-block; text-decoration:none;">Ver / Descargar Contrato</a>`
          : `<div style="background:#fff5f5; border:1px solid #feb2b2; border-radius:8px; padding:10px; color:#9b2c2c; font-size:13px;">
               <strong>⚠️ Falta contrato firmado (físico o digital)</strong><br>
               Aún no se ha subido tu contrato. Por favor acércate con Betty para entregarlo o solicitar que lo cargue a la plataforma.
             </div>`
        }
      </div>
    </section>

    <section class="card-panel">
      <h4 style="margin-top:0;">Solicitudes de cambio de renta pendientes (${pendientes.length})</h4>
      ${pendientes.length === 0 ? '<p style="color:var(--text-muted); font-size:13px;">No tienes solicitudes pendientes.</p>' : pendientes.map(r => `
        <div class="receipt-row" style="border-left-color:#f6ad55; flex-wrap:wrap; gap:8px;">
          <div>
            <strong>${fmtMoney(r.monto_anterior)} → ${fmtMoney(r.monto_nuevo)}</strong><br>
            <small style="color:var(--text-muted);">${r.motivo ? `Motivo: ${r.motivo} · ` : ''}Solicitado por: ${r.solicitado_por || 'Betty'}</small>
            ${r.contrato_url ? `<br><a href="${r.contrato_url}" target="_blank" style="font-size:12px; color:var(--accent); font-weight:700;">Ver nuevo contrato adjunto</a>` : ''}
          </div>
          <div style="display:flex; gap:6px;">
            <button class="btn app-rent-btn" data-id="${r.id}" data-monto="${r.monto_nuevo}" data-url="${r.contrato_url || ''}">Aprobar Cambio</button>
            <button class="btn btn-secondary rej-rent-btn" data-id="${r.id}">Rechazar</button>
          </div>
        </div>
      `).join('')}
    </section>

    <section class="card-panel">
      <h4 style="margin-top:0;">Historial de cambios de renta</h4>
      ${historial.length === 0 ? '<p style="color:var(--text-muted); font-size:13px;">Sin historial de cambios.</p>' : historial.map(r => `
        <div class="receipt-row" style="border-left-color:${r.estado === 'aprobado' ? '#2f855a' : '#cbd5e0'};">
          <div>
            <strong>${fmtMoney(r.monto_anterior)} → ${fmtMoney(r.monto_nuevo)}</strong> · <strong>${String(r.estado).toUpperCase()}</strong><br>
            <small style="color:var(--text-muted);">${fmtDate(r.resuelto_el || r.creado_el)}</small>
          </div>
        </div>
      `).join('')}
    </section>
  `;

  container.querySelectorAll('.app-rent-btn').forEach(btn => {
    btn.onclick = async () => {
      await supabase.from('solicitudes_renta').update({ estado: 'aprobado', resuelto_el: new Date().toISOString() }).eq('id', btn.dataset.id);
      const upd = { monto_renta: parseFloat(btn.dataset.monto) };
      if (btn.dataset.url) upd.contrato_url = btn.dataset.url;
      await supabase.from('emprendedores').update(upd).eq('id', state.user.id);
      await logAudit('Renta aprobada', `Aprobó nueva renta de ${fmtMoney(btn.dataset.monto)}`);
      alert('Cambio de renta aprobado.');
      await renderShell();
    };
  });
  container.querySelectorAll('.rej-rent-btn').forEach(btn => {
    btn.onclick = async () => {
      await supabase.from('solicitudes_renta').update({ estado: 'rechazado', resuelto_el: new Date().toISOString() }).eq('id', btn.dataset.id);
      await logAudit('Renta rechazada', 'Rechazó solicitud de cambio de renta');
      await renderShell();
    };
  });
};

// ==========================================
// 10. PERFIL: CONTRASEÑA, ENCARGADOS, TARJETA QR
// ==========================================
const renderPerfil = async (container) => {
  const nombre = state.role === 'emprendedor' ? state.profile.nombre_marca : state.profile.nombre;
  let myRackText = 'Sin asignar';
  let myProdCount = 0;
  if (state.role === 'emprendedor') {
    const [{ data: racks }, { count }] = await Promise.all([
      supabase.from('racks_espacios').select('lado, numero_rack, nivel').eq('emprendedor_id', state.user.id),
      supabase.from('productos_showroom').select('*', { count: 'exact', head: true }).eq('emprendedor_id', state.user.id).gt('stock', 0)
    ]);
    if (racks && racks.length > 0) myRackText = racks.map(r => `Rack ${r.numero_rack} (${r.lado}, N${r.nivel})`).join(' · ');
    myProdCount = count || 0;
  }

  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(window.location.origin + '#inicio')}`;

  container.innerHTML = `
    <section class="card-panel" style="max-width:560px; margin:0 auto;">
      <h3 style="margin-top:0;">Mi Perfil</h3>
      <p style="font-size:13px; color:var(--text-muted);">
        Usuario: <strong>${nombre}</strong> · Rol: <strong>${state.role.toUpperCase()}</strong>
      </p>

      ${state.role === 'emprendedor' ? `
        <div style="background:var(--bg-soft); border:1px solid var(--border-color); border-radius:10px; padding:12px; margin-bottom:14px; display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
          <img src="${qrUrl}" alt="QR Marca" style="width:92px; height:92px; border-radius:8px; background:#fff; padding:4px;" />
          <div>
            <strong>Tarjeta de Marca · ${nombre}</strong><br>
            <small style="color:var(--text-muted);">Espacio: ${myRackText}</small><br>
            <small style="color:var(--text-muted);">Productos con stock: ${myProdCount}</small><br>
            <button type="button" id="printCardBtn" class="btn btn-secondary" style="margin-top:6px; padding:4px 10px; font-size:11px;">Imprimir Tarjeta</button>
          </div>
        </div>

        <h4 style="margin-top:0;">Actualizar encargados (máx. 4)</h4>
        <form id="encargadosForm" style="margin-bottom:14px;">
          <input type="text" id="updEncs" class="form-input" value="${(state.profile.encargados || []).join(', ')}" placeholder="Nombres separados por coma" style="margin-bottom:8px;" />
          <button type="submit" class="btn btn-secondary" style="width:100%;">Guardar encargados</button>
        </form>
        <hr style="border:none; border-top:1px solid var(--border-color); margin:14px 0;" />
      ` : ''}

      <h4 style="margin-top:0;">Cambiar mi contraseña</h4>
      <form id="changePassForm" autocomplete="off">
        <div class="form-group">
          <label style="font-size:12px; font-weight:600;">Nueva contraseña (mínimo 6 caracteres)</label>
          <input type="password" id="newPass1" class="form-input" minlength="6" required />
        </div>
        <div class="form-group">
          <label style="font-size:12px; font-weight:600;">Confirmar nueva contraseña</label>
          <input type="password" id="newPass2" class="form-input" minlength="6" required />
        </div>
        <button type="submit" class="btn" style="width:100%;">Guardar nueva contraseña</button>
      </form>
    </section>
  `;

  const printBtn = document.getElementById('printCardBtn');
  if (printBtn) printBtn.onclick = () => window.print();

  const encForm = document.getElementById('encargadosForm');
  if (encForm) {
    encForm.onsubmit = async (e) => {
      e.preventDefault();
      const arr = document.getElementById('updEncs').value.split(',').map(s => s.trim()).filter(Boolean).slice(0, 4);
      const { error } = await supabase.from('emprendedores').update({ encargados: arr }).eq('id', state.user.id);
      if (error) return alert('Error: ' + error.message);
      state.profile.encargados = arr;
      await logAudit('Perfil actualizado', `Actualizó encargados de ${nombre}`);
      showToast('Guardado', 'Lista de encargados actualizada.');
    };
  }

  document.getElementById('changePassForm').onsubmit = async (e) => {
    e.preventDefault();
    const p1 = document.getElementById('newPass1').value;
    const p2 = document.getElementById('newPass2').value;
    if (p1 !== p2) return alert('Las contraseñas no coinciden.');

    const { error } = await supabase.auth.updateUser({ password: p1 });
    if (error) return alert('Error al actualizar contraseña: ' + error.message);

    if (state.role === 'emprendedor') {
      await supabase.from('emprendedores').update({ clave_respaldo: p1 }).eq('id', state.user.id);
    } else if (state.role !== 'duena') {
      await supabase.from('perfiles_harus').update({ clave_respaldo: p1 }).eq('id', state.user.id);
    }
    await logAudit('Contraseña actualizada', `${nombre} cambió su contraseña`);
    alert('Contraseña actualizada correctamente.');
    document.getElementById('newPass1').value = '';
    document.getElementById('newPass2').value = '';
  };
};

// ==========================================
// 11. ADMIN: EMPRENDEDORES, RENTAS Y CONTRATOS
// ==========================================
const renderRegistros = async (container) => {
  const { data: emps } = await supabase.from('emprendedores').select('*').order('creado_el', { ascending: false });
  const all = emps || [];
  const pendientes = all.filter(e => !e.estado || e.estado.toLowerCase() === 'pendiente');
  const activos = all.filter(e => (e.estado || '').toLowerCase() === 'activo');

  container.innerHTML = `
    <section class="card-panel">
      <h3 style="margin-top:0;">Solicitudes Pendientes (${pendientes.length})</h3>
      ${pendientes.length === 0 ? '<p style="color:var(--text-muted); font-size:13px;">Sin solicitudes pendientes.</p>' : pendientes.map(e => `
        <div class="receipt-row" style="border-left-color:#f6ad55;">
          <div><strong>${e.nombre_marca}</strong> · PENDIENTE<br><small style="color:var(--text-muted);">Giro: ${e.giro || '-'} · Encargados: ${(e.encargados || []).join(', ')}</small></div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button class="btn app-emp-btn" data-id="${e.id}" data-marca="${e.nombre_marca}">Aprobar + Contrato</button>
            <button class="btn del-emp-btn" data-id="${e.id}" data-marca="${e.nombre_marca}" style="background:#e53e3e;">Eliminar</button>
          </div>
        </div>
      `).join('')}
    </section>

    <section class="card-panel">
      <h3 style="margin-top:0;">Emprendedores Activos y Rentas (${activos.length})</h3>
      ${activos.map(e => {
        const delay = calcRentDelayDays(e.dia_pago_renta, e.renta_pagada_mes);
        return `
          <div class="receipt-row">
            <div>
              <strong>${e.nombre_marca}</strong> · Renta: <strong>${fmtMoney(e.monto_renta)}</strong> (Día ${e.dia_pago_renta || '-'})<br>
              <small style="color:${e.renta_pagada_mes ? '#2f855a' : (delay > 0 ? '#e53e3e' : 'var(--text-muted)')};">
                ${e.renta_pagada_mes ? 'PAGADA' : (delay > 0 ? `RETRASO DE ${delay} DÍAS` : 'Al corriente')}
              </small>
              ${e.contrato_url ? ` · <a href="${e.contrato_url}" target="_blank" style="font-size:12px; color:var(--accent); font-weight:700;">Ver contrato</a>` : ''}
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button class="btn btn-secondary tog-renta-btn" data-id="${e.id}" data-marca="${e.nombre_marca}" data-pagada="${e.renta_pagada_mes}" data-dia="${e.dia_pago_renta || ''}">${e.renta_pagada_mes ? 'Marcar No Pagada' : 'Marcar Pagada'}</button>
              <button class="btn chg-renta-btn" data-id="${e.id}" data-marca="${e.nombre_marca}" data-actual="${e.monto_renta || 0}">Cambiar Renta</button>
              <button class="btn del-emp-btn" data-id="${e.id}" data-marca="${e.nombre_marca}" style="background:#e53e3e;">Eliminar</button>
            </div>
          </div>
        `;
      }).join('') || '<p style="color:var(--text-muted);">Sin emprendedores activos.</p>'}
    </section>
  `;

  container.querySelectorAll('.app-emp-btn').forEach(btn => {
    btn.onclick = () => {
      const modal = document.createElement('div');
      modal.className = 'modal-bg';
      modal.innerHTML = `
        <div class="modal-card">
          <h3 style="margin-top:0;">Aprobar: ${btn.dataset.marca}</h3>
          <form id="appEmpForm">
            <div class="form-group"><label>Monto de renta mensual ($) *</label><input type="number" step="0.01" id="aeMonto" class="form-input" required /></div>
            <div class="form-group"><label>Día de pago de renta (1-31) *</label><input type="number" id="aeRenta" class="form-input" min="1" max="31" required /></div>
            <div class="form-group"><label>Día de corte (1-31) *</label><input type="number" id="aeCorte" class="form-input" min="1" max="31" required /></div>
            <div class="form-group"><label>Día de visita quincenal *</label><select id="aeVisita" class="form-input"><option>Lunes</option><option>Martes</option><option>Miércoles</option><option>Jueves</option><option>Viernes</option><option>Sábado</option><option>Domingo</option></select></div>
            <div class="form-group"><label>Contrato (PDF o imagen)</label><input type="file" id="aeContrato" class="form-input" accept=".pdf,image/*" /></div>
            <div style="display:flex; gap:8px;"><button type="submit" class="btn" style="flex:1;">Aprobar Perfil</button><button type="button" id="cancelAE" class="btn btn-secondary">Cancelar</button></div>
          </form>
        </div>
      `;
      document.body.appendChild(modal);
      document.getElementById('cancelAE').onclick = () => modal.remove();
      document.getElementById('appEmpForm').onsubmit = async (e) => {
        e.preventDefault();
        const file = document.getElementById('aeContrato').files[0];
        const contratoUrl = await uploadContratoFile(btn.dataset.id, file);
        const { error } = await supabase.from('emprendedores').update({
          estado: 'activo',
          monto_renta: parseFloat(document.getElementById('aeMonto').value),
          dia_pago_renta: parseInt(document.getElementById('aeRenta').value, 10),
          dia_corte: parseInt(document.getElementById('aeCorte').value, 10),
          dia_visita: document.getElementById('aeVisita').value,
          contrato_url: contratoUrl
        }).eq('id', btn.dataset.id);
        if (error) return alert('Error: ' + error.message);
        await logAudit('Emprendedor aprobado', btn.dataset.marca);
        modal.remove();
        renderShell();
      };
    };
  });

  container.querySelectorAll('.chg-renta-btn').forEach(btn => {
    btn.onclick = () => {
      const modal = document.createElement('div');
      modal.className = 'modal-bg';
      modal.innerHTML = `
        <div class="modal-card">
          <h3 style="margin-top:0;">Cambiar Renta: ${btn.dataset.marca}</h3>
          <form id="chgRentForm">
            <div class="form-group"><label>Nuevo monto ($) *</label><input type="number" step="0.01" id="crMonto" class="form-input" required /></div>
            <div class="form-group"><label>Motivo</label><input type="text" id="crMotivo" class="form-input" /></div>
            <div class="form-group"><label>Nuevo contrato</label><input type="file" id="crContrato" class="form-input" accept=".pdf,image/*" /></div>
            <div style="display:flex; gap:8px;"><button type="submit" class="btn" style="flex:1;">Enviar Solicitud</button><button type="button" id="cancelCR" class="btn btn-secondary">Cancelar</button></div>
          </form>
        </div>
      `;
      document.body.appendChild(modal);
      document.getElementById('cancelCR').onclick = () => modal.remove();
      document.getElementById('chgRentForm').onsubmit = async (e) => {
        e.preventDefault();
        const file = document.getElementById('crContrato').files[0];
        const contratoUrl = await uploadContratoFile(btn.dataset.id, file);
        const { error } = await supabase.from('solicitudes_renta').insert({
          emprendedor_id: btn.dataset.id, monto_anterior: parseFloat(btn.dataset.actual || 0),
          monto_nuevo: parseFloat(document.getElementById('crMonto').value), contrato_url: contratoUrl,
          motivo: document.getElementById('crMotivo').value.trim() || null, solicitado_por: state.profile.nombre, estado: 'pendiente_emprendedor'
        });
        if (error) return alert('Error: ' + error.message);
        await logAudit('Solicitud cambio renta', btn.dataset.marca);
        modal.remove();
        renderShell();
      };
    };
  });

  container.querySelectorAll('.tog-renta-btn').forEach(btn => {
    btn.onclick = async () => {
      const current = btn.dataset.pagada === 'true';
      const delay = !current ? calcRentDelayDays(btn.dataset.dia, false) : 0;
      await supabase.from('emprendedores').update({
        renta_pagada_mes: !current, ultima_fecha_pago_renta: !current ? new Date().toISOString().slice(0, 10) : null, dias_retraso_ultimo_pago: delay
      }).eq('id', btn.dataset.id);
      await logAudit('Renta actualizada', `${btn.dataset.marca}: ${!current ? 'PAGADA' : 'NO PAGADA'}`);
      renderRegistros(container);
    };
  });

  container.querySelectorAll('.del-emp-btn').forEach(btn => {
    btn.onclick = () => showDoubleConfirm({
      title: 'Eliminar emprendimiento', message: `¿Eliminar "${btn.dataset.marca}"?`, warning: 'Se borrará su perfil y stock.',
      onConfirm: async () => {
        await supabase.from('emprendedores').delete().eq('id', btn.dataset.id);
        await logAudit('Emprendedor eliminado', btn.dataset.marca);
        renderShell();
      }
    });
  });
};

// ==========================================
// 12. BITÁCORA DE AUDITORÍA (BETTY / ADMIN)
// ==========================================
const renderAuditoria = async (container) => {
  const { data: logs, error } = await supabase
    .from('auditoria_haruss')
    .select('*')
    .order('creado_el', { ascending: false })
    .limit(100);

  if (error) return container.innerHTML = `<div class="card-panel">Error cargando bitácora: ${error.message}</div>`;

  container.innerHTML = `
    <section class="card-panel">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
        <h3 style="margin:0;">Bitácora de Auditoría</h3>
        <button id="expAuditBtn" class="btn btn-secondary">Descargar Excel</button>
      </div>
      <div style="margin-top:10px;">
        ${(logs || []).map(l => `
          <div class="receipt-row">
            <div>
              <strong>${l.accion}</strong> · ${l.detalle || '-'}<br>
              <small style="color:var(--text-muted);">${l.usuario_nombre || 'Sistema'} (${l.rol || '-'}) · ${fmtDate(l.creado_el)}</small>
            </div>
          </div>
        `).join('') || '<p style="color:var(--text-muted);">Aún no hay movimientos registrados.</p>'}
      </div>
    </section>
  `;
  document.getElementById('expAuditBtn').onclick = () => exportToExcel(logs || [], 'Auditoria_Haruss.xlsx');
};

// ==========================================
// 13. CONTRASEÑAS Y PRIVACIDAD (SOLO BETTY)
// ==========================================
const renderPrivacidad = async (container) => {
  const { data: reqs, error } = await supabase.from('solicitudes_password').select('*').order('creado_el', { ascending: false });
  if (error) alert('Error cargando solicitudes: ' + error.message);

  const list = reqs || [];
  container.innerHTML = `
    <section class="card-panel">
      <h3 style="margin-top:0;">Contraseñas y Privacidad (Solo Betty)</h3>
      <p style="font-size:13px; color:var(--text-muted);">Aquí llegan las solicitudes de quienes olvidaron su contraseña.</p>
      ${list.length === 0 ? '<p style="color:var(--text-muted);">No hay solicitudes.</p>' : list.map(r => `
        <div class="receipt-row" style="border-left-color:${r.estado === 'pendiente' ? '#f6ad55' : '#2f855a'};">
          <div>
            <strong>${r.nombre_mostrar || 'Usuario'}</strong> (${r.rol})<br>
            <small style="color:var(--text-muted);">Usuario/Tel: <strong>${r.correo_o_telefono}</strong> · ${fmtDate(r.creado_el)}</small><br>
            <small>Clave registrada: <strong style="color:var(--accent);">${r.clave_actual || 'No registrada'}</strong></small><br>
            <small style="font-weight:700; color:${r.estado === 'pendiente' ? '#c05621' : '#2f855a'};">${r.estado.toUpperCase()}</small>
          </div>
          ${r.estado === 'pendiente' ? `<button class="btn mark-pass-done-btn" data-id="${r.id}" style="padding:5px 12px;">Marcar entregada</button>` : ''}
        </div>
      `).join('')}
    </section>
  `;
  container.querySelectorAll('.mark-pass-done-btn').forEach(btn => {
    btn.onclick = async () => {
      await supabase.from('solicitudes_password').update({ estado: 'entregada', resuelto_el: new Date().toISOString() }).eq('id', btn.dataset.id);
      renderShell();
    };
  });
};

// ==========================================
// 14. ARRANQUE
// ==========================================
const initApp = async () => {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { renderLogin(); return; }

  // Solo activar cierre por inactividad si el usuario desmarcó "Mantener mi sesión iniciada"
  if (localStorage.getItem('haruss_keep_signed_in') === 'false') {
    initInactivityTimeout();
  }

  state.user = session.user;
  const uid = session.user.id;
  const email = (session.user.email || '').toLowerCase();

  const { data: staff } = await supabase.from('perfiles_harus').select('*').or(`id.eq.${uid},correo.eq.${email}`).maybeSingle();
  if (staff) { state.profile = staff; state.role = staff.rol; startRealtime(); renderShell(); return; }

  const { data: emp } = await supabase.from('emprendedores').select('*').eq('id', uid).maybeSingle();
  if (emp) { state.profile = emp; state.role = 'emprendedor'; startRealtime(); renderShell(); return; }

  renderLogin();
};

initApp();
