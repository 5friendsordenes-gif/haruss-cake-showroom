import { supabase } from './config/supabaseClient.js';
import { initInactivityTimeout, logout } from './modules/auth.js';
import { exportToExcel } from './modules/exports.js';

const app = document.getElementById('app');

let deferredInstallPrompt = null;
let countdownTimerId = null;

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
        ? `<p style="font-size:14px; line-height:1.5;">En Safari: toca <strong>Compartir</strong> (cuadro con flecha) y luego <strong>Agregar a inicio</strong>.</p>`
        : `<p style="font-size:14px; line-height:1.5;">Abre el menú del navegador (<strong>⋮</strong>) y toca <strong>Instalar aplicación</strong> o <strong>Agregar a pantalla principal</strong>.</p>`
      }
    </div>
  `;
  document.body.appendChild(modal);
  document.getElementById('closeInstallModal').onclick = () => modal.remove();
};

// ==========================================
// MODAL DE DOBLE CONFIRMACIÓN PERSONALIZADO
// ==========================================
const showDoubleConfirm = ({ title, message, warning, confirmLabel = 'Sí, eliminar definitivamente', onConfirm }) => {
  const modal = document.createElement('div');
  modal.className = 'modal-bg';
  let step = 1;

  const renderStep = () => {
    if (step === 1) {
      modal.innerHTML = `
        <div class="modal-card" style="max-width:420px;">
          <h3 style="margin-top:0; color:#c53030;">${title}</h3>
          <p style="font-size:14px; color:#2d3748; margin:8px 0;">${message}</p>
          ${warning ? `<div style="background:#fff5f5; border:1px solid #feb2b2; border-radius:8px; padding:10px; font-size:13px; color:#9b2c2c; margin:10px 0;">${warning}</div>` : ''}
          <div style="display:flex; gap:8px; margin-top:14px;">
            <button id="dcNextBtn" class="btn" style="flex:1; background:#e53e3e; color:#fff;">Continuar</button>
            <button id="dcCancelBtn" class="btn btn-secondary" style="flex:1;">Cancelar</button>
          </div>
        </div>
      `;
      modal.querySelector('#dcCancelBtn').onclick = () => modal.remove();
      modal.querySelector('#dcNextBtn').onclick = () => {
        step = 2;
        renderStep();
      };
    } else {
      modal.innerHTML = `
        <div class="modal-card" style="max-width:420px; border:2px solid #e53e3e;">
          <h3 style="margin-top:0; color:#9b2c2c;">Segunda confirmación requerida</h3>
          <p style="font-size:14px; color:#2d3748; margin:8px 0;">Esta acción <strong>no se puede deshacer</strong>.</p>
          <p style="font-size:13px; color:#4a5568; margin:6px 0;">${message}</p>
          <div style="display:flex; gap:8px; margin-top:14px;">
            <button id="dcConfirmBtn" class="btn" style="flex:1; background:#c53030; color:#fff;">${confirmLabel}</button>
            <button id="dcCancelBtn" class="btn btn-secondary">Cancelar</button>
          </div>
        </div>
      `;
      modal.querySelector('#dcCancelBtn').onclick = () => modal.remove();
      modal.querySelector('#dcConfirmBtn').onclick = async () => {
        const btn = modal.querySelector('#dcConfirmBtn');
        btn.disabled = true;
        btn.textContent = 'Eliminando...';
        try {
          await onConfirm();
        } finally {
          modal.remove();
        }
      };
    }
  };

  document.body.appendChild(modal);
  renderStep();
};

const clearCountdownTimer = () => {
  if (countdownTimerId) {
    clearInterval(countdownTimerId);
    countdownTimerId = null;
  }
};

const startEventCountdowns = () => {
  clearCountdownTimer();
  const updateAll = () => {
    const els = document.querySelectorAll('[data-event-target]');
    if (els.length === 0) {
      clearCountdownTimer();
      return;
    }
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

let state = {
  user: null,
  role: null, // 'duena' | 'admin' | 'empleado' | 'emprendedor'
  profile: null,
  activeTab: 'muro',
  notifCount: 0,
  unreadMsgs: 0,
  pendingApps: 0,
  pendingMoves: 0,
  pendingCortes: 0,
  selectedChatUser: null
};

const isStaff = () => ['duena', 'admin', 'empleado'].includes(state.role);
const isAdmin = () => ['duena', 'admin'].includes(state.role);

const toAuthEmail = (input) => {
  const clean = input.trim().toLowerCase();
  if (clean.includes('@')) return clean;
  const digits = clean.replace(/\D/g, '');
  return `${digits}@harusscake.com`;
};

const fmtMoney = (n) => `$${Number(n || 0).toFixed(2)}`;
const fmtDate = (iso) => iso ? new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }) : '-';
const fmtOnlyDate = (dateStr) => {
  if (!dateStr) return '-';
  const parts = String(dateStr).slice(0, 10).split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

// ==========================================
// 1. PANTALLA DE ACCESO Y REGISTRO
// ==========================================
const renderLogin = () => {
  clearCountdownTimer();
  app.innerHTML = `
    <div class="auth-card" style="max-width: 420px; margin: 40px auto;">
      <h2 style="text-align:center; margin-bottom: 6px;">Haruss Cake</h2>
      <p style="text-align:center; font-size:13px; color:#718096; margin-top:0;">Showroom & Cafetería</p>

      <form id="loginForm" autocomplete="off">
        <div class="form-group">
          <label style="font-size:12px; font-weight:600;">Teléfono (10 dígitos) o Usuario</label>
          <input type="text" id="loginUser" class="form-input" placeholder="Usuario" autocomplete="off" required />
        </div>
        <div class="form-group">
          <label style="font-size:12px; font-weight:600;">Contraseña</label>
          <input type="password" id="loginPass" class="form-input" placeholder="Contraseña" autocomplete="off" required />
        </div>
        <button type="submit" class="btn" style="width:100%;">Iniciar Sesión</button>
      </form>

      <div style="text-align:center; margin-top:16px; border-top:1px solid #e2e8f0; padding-top:14px;">
        <p style="font-size:12px; color:#4a5568; margin-bottom:8px;">¿Eres nuevo emprendedor en el showroom?</p>
        <button id="openRegisterBtn" class="btn btn-secondary" style="width:100%; margin-bottom:8px;">Registrar Emprendimiento</button>
        <button id="loginInstallBtn" class="btn" style="width:100%;">Descargar App</button>
      </div>
    </div>
  `;

  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const userInput = document.getElementById('loginUser').value.trim();
    const password = document.getElementById('loginPass').value;
    const email = toAuthEmail(userInput);

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) alert('Credenciales inválidas: ' + error.message);
    else initApp();
  });

  document.getElementById('openRegisterBtn').addEventListener('click', renderRegisterModal);
  document.getElementById('loginInstallBtn').addEventListener('click', handleInstallAppClick);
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
        <div class="form-group">
          <label>Nombre del Emprendimiento *</label>
          <input type="text" id="regMarca" class="form-input" required />
        </div>
        <div class="form-group">
          <label>Logotipo (Imagen)</label>
          <input type="file" id="regLogo" class="form-input" accept="image/*" />
        </div>
        <div class="form-group">
          <label>Encargados (máximo 4) *</label>
          <div id="encargadosContainer">
            <input type="text" class="form-input enc-input" placeholder="Encargado 1 (Principal)" required style="margin-bottom:6px;" />
          </div>
          <button type="button" id="addEncBtn" class="btn btn-secondary" style="font-size:12px; padding:4px 10px;">+ Agregar encargado</button>
        </div>
        <div class="form-group">
          <label>Teléfono a 10 dígitos (solo para iniciar sesión) *</label>
          <input type="tel" id="regTel" class="form-input" pattern="[0-9]{10}" maxlength="10" placeholder="Ej. 5512345678" required />
        </div>
        <div class="form-group">
          <label>Crea tu contraseña *</label>
          <input type="password" id="regPass" class="form-input" minlength="6" placeholder="Mínimo 6 caracteres" required />
        </div>
        <div class="form-group">
          <label>Giro *</label>
          <input type="text" id="regGiro" class="form-input" placeholder="Ej. Repostería, Moda, Coleccionables..." required />
        </div>
        <div class="form-group">
          <label>Tipo de productos *</label>
          <select id="regTipo" class="form-input" required>
            <option value="alimento">Alimento</option>
            <option value="prenda">Prenda</option>
            <option value="coleccionable">Coleccionable</option>
            <option value="consumibles">Consumibles</option>
            <option value="llaveros">Llaveros</option>
            <option value="otro">Otro</option>
          </select>
        </div>
        <div class="form-group" id="otroWrap" style="display:none;">
          <label>Especifica el tipo de producto *</label>
          <input type="text" id="regTipoOtro" class="form-input" placeholder="¿Qué productos vendes?" />
        </div>
        <button type="submit" class="btn" style="width:100%;">Enviar Solicitud de Registro</button>
      </form>
    </div>
  `;
  document.body.appendChild(modal);

  document.getElementById('closeReg').onclick = () => modal.remove();

  let encCount = 1;
  document.getElementById('addEncBtn').onclick = () => {
    if (encCount >= 4) return alert('Solo se permiten hasta 4 encargados por marca.');
    encCount++;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'form-input enc-input';
    input.placeholder = `Encargado ${encCount}`;
    input.style.marginBottom = '6px';
    document.getElementById('encargadosContainer').appendChild(input);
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

    if (tel.length !== 10) return alert('El teléfono debe tener exactamente 10 dígitos.');
    if (tipo === 'otro' && !tipoOtro) return alert('Por favor especifica qué tipo de producto vendes.');

    const authEmail = `${tel}@harusscake.com`;
    const { data: authData, error: authErr } = await supabase.auth.signUp({
      email: authEmail,
      password: pass,
      options: { data: { nombre: marca } }
    });

    if (authErr) return alert('Error al crear cuenta: ' + authErr.message);

    let logoUrl = null;
    if (logoFile) {
      const path = `${authData.user.id}/${Date.now()}_${logoFile.name}`;
      const { error: upErr } = await supabase.storage.from('logos').upload(path, logoFile);
      if (!upErr) {
        const { data: urlData } = supabase.storage.from('logos').getPublicUrl(path);
        logoUrl = urlData.publicUrl;
      }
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
      estado: 'pendiente'
    });

    if (dbErr) return alert('Error al guardar perfil: ' + dbErr.message);

    alert('Registro enviado. Betty revisará y aprobará tu cuenta pronto.');
    modal.remove();
    await supabase.auth.signOut();
  };
};

// ==========================================
// 2. CONTADORES DE NOTIFICACIONES
// ==========================================
const refreshNotifications = async () => {
  const uid = state.user.id;
  const { count: unread } = await supabase
    .from('mensajes_internos')
    .select('*', { count: 'exact', head: true })
    .eq('destinatario_id', uid)
    .eq('leido', false);
  state.unreadMsgs = unread || 0;

  if (isAdmin()) {
    const { count: pApps } = await supabase
      .from('emprendedores')
      .select('*', { count: 'exact', head: true })
      .eq('estado', 'pendiente');
    const { count: pMoves } = await supabase
      .from('movimientos_stock')
      .select('*', { count: 'exact', head: true })
      .eq('estado', 'pendiente');
    const { count: pCortes } = await supabase
      .from('cortes_showroom')
      .select('*', { count: 'exact', head: true })
      .eq('estado', 'pendiente_emprendedor');
    state.pendingApps = pApps || 0;
    state.pendingMoves = pMoves || 0;
    state.pendingCortes = pCortes || 0;
  } else if (state.role === 'emprendedor') {
    const { count: pCortes } = await supabase
      .from('cortes_showroom')
      .select('*', { count: 'exact', head: true })
      .eq('emprendedor_id', uid)
      .eq('estado', 'pendiente_emprendedor');
    state.pendingCortes = pCortes || 0;
    state.pendingApps = 0;
    state.pendingMoves = 0;
  }

  state.notifCount = state.unreadMsgs + state.pendingApps + state.pendingMoves + state.pendingCortes;
};

// ==========================================
// 3. SHELL PRINCIPAL CON MENÚ DESPLEGABLE
// ==========================================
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
    document.getElementById('logoutBtn').onclick = logout;
    return;
  }

  const menuItems = [
    { id: 'muro', label: 'Muro Comunitario', badge: 0 },
    { id: 'mensajes', label: 'Mensajes', badge: state.unreadMsgs },
    { id: 'mapa', label: 'Mapa de Racks', badge: 0 },
    { id: 'stock', label: 'Stock e Inventario', badge: isAdmin() ? state.pendingMoves : 0 },
    { id: 'ventas', label: 'Ventas y Cortes', badge: state.pendingCortes }
  ];

  if (isAdmin()) {
    menuItems.push({ id: 'registros', label: 'Emprendedores / Solicitudes', badge: state.pendingApps });
  }

  app.innerHTML = `
    <header class="top-bar">
      <div style="display:flex; align-items:center; gap:12px;">
        <button id="openDrawerBtn" class="menu-btn">
          ☰ Menú ${state.notifCount > 0 ? `<span class="badge-notif">${state.notifCount}</span>` : ''}
        </button>
        <div>
          <strong style="font-size:16px;">Haruss Cake</strong><br>
          <small style="color:#4a5568;">${nombreMostrar} · ${state.role.toUpperCase()}</small>
        </div>
      </div>
      <div style="display:flex; align-items:center; gap:8px;">
        <button id="installAppBtn" class="btn" style="padding:6px 12px; font-size:12px;">Descargar App</button>
        <button id="logoutBtn" class="btn btn-secondary" style="padding:6px 12px; font-size:12px;">Salir</button>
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
    </nav>

    <main id="tabContent" style="padding:16px; max-width:960px; margin:0 auto;"></main>
  `;

  document.getElementById('installAppBtn').onclick = handleInstallAppClick;
  document.getElementById('logoutBtn').onclick = logout;
  const drawer = document.getElementById('sideDrawer');
  const overlay = document.getElementById('drawerOverlay');
  const closeDrawer = () => { drawer.classList.remove('open'); overlay.classList.remove('open'); };
  document.getElementById('openDrawerBtn').onclick = () => { drawer.classList.add('open'); overlay.classList.add('open'); };
  document.getElementById('closeDrawerBtn').onclick = closeDrawer;
  overlay.onclick = closeDrawer;

  document.querySelectorAll('.drawer-item').forEach(btn => {
    btn.onclick = () => {
      state.activeTab = btn.dataset.tab;
      closeDrawer();
      renderShell();
    };
  });

  const container = document.getElementById('tabContent');
  if (state.activeTab === 'muro') await renderMuro(container);
  else if (state.activeTab === 'mensajes') await renderMensajes(container);
  else if (state.activeTab === 'mapa') await renderMapa(container);
  else if (state.activeTab === 'stock') await renderStock(container);
  else if (state.activeTab === 'ventas') await renderVentas(container);
  else if (state.activeTab === 'registros' && isAdmin()) await renderRegistros(container);
};

// ==========================================
// 4. MÓDULO: MURO COMUNITARIO (EVENTOS, EXCLUSIONES, FECHA EN COMENTARIOS, BORRADO)
// ==========================================
const renderMuro = async (container) => {
  clearCountdownTimer();
  const [
    { data: anuncios, error: annErr },
    { data: reacciones },
    { data: comentarios },
    { data: emps }
  ] = await Promise.all([
    supabase.from('muro_anuncios').select('*').order('creado_el', { ascending: false }),
    supabase.from('muro_reacciones').select('*'),
    supabase.from('muro_comentarios').select('*').order('creado_el', { ascending: true }),
    supabase.from('emprendedores').select('id, nombre_marca, estado').eq('estado', 'activo').order('nombre_marca')
  ]);

  if (annErr) console.error('Error cargando muro:', annErr);

  const myName = state.role === 'emprendedor' ? state.profile.nombre_marca : state.profile.nombre;
  const activeEmps = emps || [];

  // Filtrar publicaciones excluidas si el usuario es emprendedor
  const visibleAnuncios = (anuncios || []).filter(a => {
    if (isStaff()) return true;
    const excluidos = Array.isArray(a.excluidos) ? a.excluidos : [];
    return !excluidos.includes(state.user.id);
  });

  container.innerHTML = `
    ${state.role === 'emprendedor' ? `
      <div class="card-panel" style="display:flex; flex-wrap:wrap; gap:12px; justify-content:space-between; align-items:center; background:#f8fafc;">
        <div><strong>Próximo día de pago de renta:</strong> Día ${state.profile.dia_pago_renta || '-'} de cada mes</div>
        <div><strong>Estado de renta:</strong> <span style="font-weight:700; color:${state.profile.renta_pagada_mes ? '#2f855a' : '#c53030'};">${state.profile.renta_pagada_mes ? 'PAGADA' : 'PENDIENTE'}</span></div>
        <div><strong>Día de corte:</strong> Día ${state.profile.dia_corte || '-'}</div>
        <div><strong>Visita (c/2 sem):</strong> ${state.profile.dia_visita || '-'}</div>
      </div>
    ` : ''}

    ${isAdmin() ? `
      <section class="card-panel">
        <h3 style="margin-top:0;">Publicar Anuncio o Evento (Solo Betty / Admin)</h3>
        <form id="muroForm">
          <input type="text" id="muroTitulo" class="form-input" placeholder="Título del anuncio o evento" required style="margin-bottom:8px;" />
          <textarea id="muroMsg" class="form-input" rows="3" placeholder="Escribe el aviso para los emprendedores..." required style="margin-bottom:8px;"></textarea>

          <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; margin-bottom:10px;">
            <label style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:600; cursor:pointer;">
              <input type="checkbox" id="muroEsEvento" />
              Programar como Evento (mostrar cuenta regresiva)
            </label>
            <div id="muroEventoWrap" style="display:none; margin-top:8px;">
              <label style="font-size:12px; color:#4a5568; display:block; margin-bottom:4px;">Selecciona fecha y hora del evento:</label>
              <input type="datetime-local" id="muroFechaEvento" class="form-input" />
            </div>
          </div>

          <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; margin-bottom:10px;">
            <div style="font-size:13px; font-weight:600; margin-bottom:6px;">Excluir emprendimientos (opcional — quienes marques NO verán esta publicación):</div>
            ${activeEmps.length === 0
              ? '<small style="color:#718096;">Aún no hay emprendimientos activos.</small>'
              : `<div style="display:flex; flex-wrap:wrap; gap:8px;">
                  ${activeEmps.map(emp => `
                    <label style="display:inline-flex; align-items:center; gap:5px; font-size:12px; background:#fff; border:1px solid #cbd5e0; border-radius:6px; padding:4px 8px; cursor:pointer;">
                      <input type="checkbox" class="muro-excl-chk" value="${emp.id}" />
                      ${emp.nombre_marca}
                    </label>
                  `).join('')}
                </div>`
            }
          </div>

          <button type="submit" class="btn">Publicar en el Muro</button>
        </form>
      </section>
    ` : ''}

    <section class="card-panel">
      <h3 style="margin-top:0;">Anuncios de Haruss Cake</h3>
      ${visibleAnuncios.length === 0 ? '<p style="color:#718096;">Aún no hay anuncios publicados.</p>' : visibleAnuncios.map(a => {
        const reacts = (reacciones || []).filter(r => r.anuncio_id === a.id);
        const myReact = reacts.find(r => r.usuario_id === state.user.id);
        const coms = (comentarios || []).filter(c => c.anuncio_id === a.id);
        const excluidos = Array.isArray(a.excluidos) ? a.excluidos : [];
        return `
          <div style="border:1px solid #e2e8f0; border-radius:10px; padding:14px; margin-bottom:14px; background:#fff;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">
              <div>
                <strong style="font-size:15px;">${a.es_evento ? '📅 ' : ''}${a.titulo}</strong><br>
                <small style="color:#718096;">Publicado: ${fmtDate(a.creado_el)}</small>
                ${isAdmin() && excluidos.length > 0
                  ? `<br><span class="excluidos-tag">Oculto para: ${excluidos.length} ${excluidos.length === 1 ? 'marca' : 'marcas'}</span>`
                  : ''}
              </div>
              ${isAdmin() ? `
                <button class="btn del-post-btn" data-id="${a.id}" data-titulo="${String(a.titulo).replace(/"/g, '&quot;')}" style="background:#e53e3e; color:#fff; padding:4px 10px; font-size:11px;">Eliminar</button>
              ` : ''}
            </div>

            ${a.es_evento && a.fecha_evento ? `
              <div class="event-countdown-box">
                <div style="font-size:12px; font-weight:700; color:#4a5568;">Fecha del evento: ${fmtDate(a.fecha_evento)}</div>
                <div data-event-target="${a.fecha_evento}">Calculando tiempo restante...</div>
              </div>
            ` : ''}

            <p style="margin:10px 0; font-size:14px;">${a.mensaje}</p>

            <div style="display:flex; gap:8px; align-items:center; margin-bottom:10px; flex-wrap:wrap;">
              <button class="btn btn-secondary react-btn" data-id="${a.id}" data-tipo="like" style="padding:4px 10px; font-size:12px; ${myReact?.tipo === 'like' ? 'background:#cde5ff;' : ''}">👍 ${reacts.filter(r => r.tipo === 'like').length}</button>
              <button class="btn btn-secondary react-btn" data-id="${a.id}" data-tipo="love" style="padding:4px 10px; font-size:12px; ${myReact?.tipo === 'love' ? 'background:#ffdce5;' : ''}">❤️ ${reacts.filter(r => r.tipo === 'love').length}</button>
              <button class="btn btn-secondary react-btn" data-id="${a.id}" data-tipo="enterado" style="padding:4px 10px; font-size:12px; ${myReact?.tipo === 'enterado' ? 'background:#c6f6d5;' : ''}">✅ Enterado ${reacts.filter(r => r.tipo === 'enterado').length}</button>
            </div>

            <div style="background:#f8fafc; border-radius:8px; padding:10px;">
              ${coms.map(c => `
                <div style="font-size:13px; margin-bottom:6px; padding-bottom:4px; border-bottom:1px solid #edf2f7;">
                  <div style="display:flex; justify-content:space-between; gap:8px;">
                    <strong>${c.nombre_mostrar}</strong>
                    <small style="color:#718096; font-size:11px;">${fmtDate(c.creado_el)}</small>
                  </div>
                  <div>${c.comentario}</div>
                </div>
              `).join('')}
              <form class="com-form" data-id="${a.id}" style="display:flex; gap:6px; margin-top:6px;">
                <input type="text" class="form-input com-input" placeholder="Comentar como ${myName}..." required />
                <button type="submit" class="btn" style="padding:6px 12px;">Enviar</button>
              </form>
            </div>
          </div>
        `;
      }).join('')}
    </section>
  `;

  startEventCountdowns();

  if (isAdmin()) {
    const chkEv = document.getElementById('muroEsEvento');
    const wrapEv = document.getElementById('muroEventoWrap');
    const inpFechaEv = document.getElementById('muroFechaEvento');
    chkEv.onchange = () => {
      wrapEv.style.display = chkEv.checked ? 'block' : 'none';
      inpFechaEv.required = chkEv.checked;
    };

    document.getElementById('muroForm').onsubmit = async (e) => {
      e.preventDefault();
      const tituloEl = document.getElementById('muroTitulo');
      const msgEl = document.getElementById('muroMsg');
      const esEvento = chkEv.checked;
      const fechaEventoRaw = inpFechaEv.value;
      const excluidos = Array.from(document.querySelectorAll('.muro-excl-chk:checked')).map(c => c.value);

      if (esEvento && !fechaEventoRaw) {
        return alert('Por favor selecciona la fecha y hora del evento.');
      }

      const { error } = await supabase.from('muro_anuncios').insert({
        autor_id: state.user.id,
        autor_nombre: myName,
        titulo: tituloEl.value.trim(),
        mensaje: msgEl.value.trim(),
        es_evento: esEvento,
        fecha_evento: esEvento ? new Date(fechaEventoRaw).toISOString() : null,
        excluidos
      });

      if (error) {
        alert('Error al publicar el anuncio: ' + error.message);
        return;
      }

      tituloEl.value = '';
      msgEl.value = '';
      chkEv.checked = false;
      inpFechaEv.value = '';
      await renderMuro(container);
    };

    container.querySelectorAll('.del-post-btn').forEach(btn => {
      btn.onclick = () => {
        showDoubleConfirm({
          title: 'Eliminar publicación',
          message: `¿Seguro que quieres eliminar la publicación "${btn.dataset.titulo}"?`,
          warning: 'También se borrarán sus reacciones y comentarios asociados.',
          onConfirm: async () => {
            const { error } = await supabase.from('muro_anuncios').delete().eq('id', btn.dataset.id);
            if (error) return alert('Error al eliminar publicación: ' + error.message);
            await renderMuro(container);
          }
        });
      };
    });
  }

  container.querySelectorAll('.react-btn').forEach(btn => {
    btn.onclick = async () => {
      const anuncio_id = btn.dataset.id;
      const tipo = btn.dataset.tipo;
      await supabase.from('muro_reacciones').upsert({ anuncio_id, usuario_id: state.user.id, tipo }, { onConflict: 'anuncio_id,usuario_id' });
      renderMuro(container);
    };
  });

  container.querySelectorAll('.com-form').forEach(form => {
    form.onsubmit = async (e) => {
      e.preventDefault();
      const input = form.querySelector('.com-input');
      const { error } = await supabase.from('muro_comentarios').insert({
        anuncio_id: form.dataset.id,
        usuario_id: state.user.id,
        nombre_mostrar: myName,
        comentario: input.value.trim()
      });
      if (error) return alert('Error al comentar: ' + error.message);
      renderMuro(container);
    };
  });
};

// ==========================================
// 5. MÓDULO: MENSAJES INTERNOS (SIN TELÉFONOS)
// ==========================================
const renderMensajes = async (container) => {
  const [{ data: staff }, { data: emps }] = await Promise.all([
    supabase.from('perfiles_harus').select('id, nombre, rol'),
    supabase.from('emprendedores').select('id, nombre_marca').eq('estado', 'activo')
  ]);

  const contacts = [
    ...(staff || []).map(s => ({ id: s.id, label: `${s.nombre} (Haruss)` })),
    ...(emps || []).map(e => ({ id: e.id, label: e.nombre_marca }))
  ].filter(c => c.id !== state.user.id);

  if (!state.selectedChatUser && contacts.length > 0) state.selectedChatUser = contacts[0].id;

  let msgs = [];
  if (state.selectedChatUser) {
    await supabase.from('mensajes_internos')
      .update({ leido: true })
      .eq('remitente_id', state.selectedChatUser)
      .eq('destinatario_id', state.user.id);

    const { data } = await supabase.from('mensajes_internos')
      .select('*')
      .or(`and(remitente_id.eq.${state.user.id},destinatario_id.eq.${state.selectedChatUser}),and(remitente_id.eq.${state.selectedChatUser},destinatario_id.eq.${state.user.id})`)
      .order('creado_el', { ascending: true });
    msgs = data || [];
  }

  container.innerHTML = `
    <section class="card-panel">
      <h3 style="margin-top:0;">Mensajes Internos</h3>
      <div class="form-group">
        <label>Chatear con:</label>
        <select id="chatSelect" class="form-input">
          ${contacts.map(c => `<option value="${c.id}" ${c.id === state.selectedChatUser ? 'selected' : ''}>${c.label}</option>`).join('')}
        </select>
      </div>
      <div style="border:1px solid #e2e8f0; border-radius:8px; padding:12px; height:280px; overflow-y:auto; background:#f8fafc; margin-bottom:10px;">
        ${msgs.length === 0 ? '<p style="color:#718096; font-size:13px;">Inicia la conversación.</p>' : msgs.map(m => {
          const mine = m.remitente_id === state.user.id;
          return `
            <div style="text-align:${mine ? 'right' : 'left'}; margin-bottom:8px;">
              <span style="display:inline-block; padding:8px 12px; border-radius:10px; font-size:13px; background:${mine ? '#cde5ff' : '#ffdce5'};">
                ${m.mensaje}
              </span><br>
              <small style="font-size:10px; color:#718096;">${fmtDate(m.creado_el)}</small>
            </div>
          `;
        }).join('')}
      </div>
      <form id="chatForm" style="display:flex; gap:8px;">
        <input type="text" id="chatInput" class="form-input" placeholder="Escribe tu mensaje..." required />
        <button type="submit" class="btn">Enviar</button>
      </form>
    </section>
  `;

  document.getElementById('chatSelect').onchange = (e) => {
    state.selectedChatUser = e.target.value;
    renderShell();
  };

  document.getElementById('chatForm').onsubmit = async (e) => {
    e.preventDefault();
    const txt = document.getElementById('chatInput').value.trim();
    if (!txt || !state.selectedChatUser) return;
    await supabase.from('mensajes_internos').insert({
      remitente_id: state.user.id,
      destinatario_id: state.selectedChatUser,
      mensaje: txt
    });
    renderMensajes(container);
  };
};

// ==========================================
// 6. MÓDULO: MAPA DE RACKS (PLANTA + FRONTAL 5 NIVELES)
// ==========================================
const renderMapa = async (container) => {
  const [{ data: cfg, error: cfgErr }, { data: slots, error: slotsErr }, { data: emps, error: empsErr }] = await Promise.all([
    supabase.from('config_showroom').select('*').eq('id', 1).maybeSingle(),
    supabase.from('racks_espacios').select('*'),
    supabase.from('emprendedores').select('id, nombre_marca, logo_url, estado').order('nombre_marca')
  ]);

  if (cfgErr || slotsErr || empsErr) {
    console.error('Error cargando mapa:', { cfgErr, slotsErr, empsErr });
  }

  const activeEmps = (emps || []).filter(e => (e.estado || '').toLowerCase() === 'activo');
  const leftCount = Number(cfg?.racks_izquierda ?? 0);
  const rightCount = Number(cfg?.racks_derecha ?? 0);
  const empMap = Object.fromEntries(activeEmps.map(e => [e.id, e]));

  const buildRackMini = (lado, num) => {
    const occupied = (slots || []).filter(
      s => s.lado === lado && Number(s.numero_rack) === num && s.emprendedor_id
    ).length;
    const cls = occupied === 5 ? 'full' : occupied > 0 ? 'partial' : '';
    const statusTxt = occupied === 5 ? 'LLENO (5/5)' : `${5 - occupied} libres`;
    return `<div class="rack-mini ${cls}" data-lado="${lado}" data-num="${num}">Rack ${num}<br><small>${statusTxt}</small></div>`;
  };

  container.innerHTML = `
    <section class="card-panel">
      <h3 style="margin-top:0;">Mapa del Showroom (Vista de Planta)</h3>
      ${isAdmin() ? `
        <form id="cfgRacksForm" style="display:flex; gap:10px; flex-wrap:wrap; margin-bottom:14px;">
          <input type="number" id="numLeft" class="form-input" style="width:160px;" placeholder="Racks izquierda" min="0" value="${leftCount}" required />
          <input type="number" id="numRight" class="form-input" style="width:160px;" placeholder="Racks derecha" min="0" value="${rightCount}" required />
          <button type="submit" class="btn">Actualizar Racks</button>
        </form>
      ` : ''}

      <p style="font-size:12px; color:#4a5568; text-align:center;">Haz clic en cualquier rack para ver sus 5 niveles de frente (abajo hacia arriba).</p>
      <div class="showroom-floor">
        <div class="floor-label">MOSTRADOR</div>
        <div class="floor-middle">
          <div class="rack-col">
            ${leftCount > 0 ? Array.from({ length: leftCount }, (_, i) => buildRackMini('izquierda', i + 1)).join('') : '<small style="color:#718096;">Sin racks izq.</small>'}
          </div>
          <div class="rack-col">
            ${rightCount > 0 ? Array.from({ length: rightCount }, (_, i) => buildRackMini('derecha', i + 1)).join('') : '<small style="color:#718096;">Sin racks der.</small>'}
          </div>
        </div>
        <div class="floor-label">ENTRADA</div>
      </div>
    </section>
  `;

  if (isAdmin()) {
    document.getElementById('cfgRacksForm').onsubmit = async (e) => {
      e.preventDefault();
      const racks_izquierda = Math.max(0, parseInt(document.getElementById('numLeft').value, 10) || 0);
      const racks_derecha = Math.max(0, parseInt(document.getElementById('numRight').value, 10) || 0);

      const { error } = await supabase
        .from('config_showroom')
        .upsert({ id: 1, racks_izquierda, racks_derecha, actualizado_el: new Date().toISOString() }, { onConflict: 'id' });

      if (error) return alert('Error al actualizar racks: ' + error.message);
      await renderMapa(container);
    };
  }

  container.querySelectorAll('.rack-mini').forEach(el => {
    el.onclick = () => openRackFrontModal(
      el.dataset.lado,
      parseInt(el.dataset.num, 10),
      activeEmps,
      empMap,
      container
    );
  });
};

const openRackFrontModal = async (lado, num, emps, empMap, parentContainer) => {
  const { data: freshSlots, error: loadErr } = await supabase
    .from('racks_espacios')
    .select('*')
    .eq('lado', lado)
    .eq('numero_rack', num);

  if (loadErr) {
    alert('Error al cargar espacios del rack: ' + loadErr.message);
    return;
  }

  const slots = freshSlots || [];
  const modal = document.createElement('div');
  modal.className = 'modal-bg';

  const levelHtml = [1, 2, 3, 4, 5].map(nivel => {
    const slot = slots.find(s => Number(s.nivel) === nivel);
    const emp = slot?.emprendedor_id ? empMap[slot.emprendedor_id] : null;
    return `
      <div class="rack-level-box">
        <div>
          <strong>Espacio ${nivel}</strong><br>
          <span style="font-size:13px; color:#2d3748;">${emp ? emp.nombre_marca : 'Disponible'}</span>
        </div>
        ${isAdmin() ? `
          <input list="empsList" class="form-input rack-assign-input" data-nivel="${nivel}"
            style="width:170px;" placeholder="Buscar marca..." value="${emp ? emp.nombre_marca : ''}" />
        ` : ''}
      </div>
    `;
  }).join('');

  modal.innerHTML = `
    <div class="modal-card">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <h3 style="margin:0;">Rack ${num} (${lado})</h3>
        <button id="closeRackModal" class="btn btn-secondary" style="padding:4px 10px;">X</button>
      </div>
      <datalist id="empsList">
        ${emps.map(e => `<option value="${e.nombre_marca}"></option>`).join('')}
      </datalist>
      <div class="rack-front-view">${levelHtml}</div>
      ${isAdmin() ? `<button id="saveRackBtn" class="btn" style="width:100%; margin-top:12px;">Guardar Espacios</button>` : ''}
    </div>
  `;
  document.body.appendChild(modal);
  document.getElementById('closeRackModal').onclick = () => modal.remove();

  if (isAdmin()) {
    document.getElementById('saveRackBtn').onclick = async () => {
      const inputs = Array.from(modal.querySelectorAll('.rack-assign-input'));
      const rows = [];
      const unmatched = [];

      for (const inp of inputs) {
        const nivel = parseInt(inp.dataset.nivel, 10);
        const val = inp.value.trim();
        if (!val) {
          rows.push({ lado, numero_rack: num, nivel, emprendedor_id: null });
          continue;
        }
        const found = emps.find(e => e.nombre_marca.trim().toLowerCase() === val.toLowerCase());
        if (!found) {
          unmatched.push(`Espacio ${nivel}: "${val}"`);
          continue;
        }
        rows.push({ lado, numero_rack: num, nivel, emprendedor_id: found.id });
      }

      if (unmatched.length > 0) {
        alert('Estas marcas no coinciden con emprendedores activos (elige una de la lista):\n' + unmatched.join('\n'));
        return;
      }

      const { error } = await supabase
        .from('racks_espacios')
        .upsert(rows, { onConflict: 'lado,numero_rack,nivel' });

      if (error) {
        alert('Error al guardar espacios: ' + error.message);
        return;
      }

      modal.remove();
      await renderMapa(parentContainer);
    };
  }
};

// ==========================================
// 7. MÓDULO: STOCK (DOBLE APROBACIÓN + EXCEL)
// ==========================================
const renderStock = async (container) => {
  const { data: emps } = await supabase.from('emprendedores').select('id, nombre_marca').eq('estado', 'activo').order('nombre_marca');
  const selectedEmpId = isStaff() ? (emps?.[0]?.id || null) : state.user.id;

  const renderInner = async (empId) => {
    const [{ data: prods }, { data: moves }] = await Promise.all([
      empId ? supabase.from('productos_showroom').select('*').eq('emprendedor_id', empId).order('nombre') : { data: [] },
      empId ? supabase.from('movimientos_stock').select('*').eq('emprendedor_id', empId).order('solicitado_el', { ascending: false }) : { data: [] }
    ]);

    const bodyEl = document.getElementById('stockBody');
    bodyEl.innerHTML = `
      ${state.role === 'emprendedor' ? `
        <div class="card-panel">
          <h4 style="margin-top:0;">Solicitar Ingreso / Retiro de Stock</h4>
          <form id="newProdForm" style="display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:8px;">
            <input type="text" id="npNombre" class="form-input" placeholder="Producto" required />
            <input type="number" step="0.01" id="npPrecio" class="form-input" placeholder="Precio ($)" required />
            <input type="number" id="npCant" class="form-input" placeholder="Cantidad" required min="1" />
            <input type="text" id="npDesc" class="form-input" placeholder="Descripción" />
            <button type="submit" class="btn">Solicitar Ingreso</button>
          </form>
        </div>
      ` : ''}

      <div class="card-panel">
        <h4 style="margin-top:0;">Productos en Showroom</h4>
        <table style="width:100%; border-collapse:collapse; font-size:13px;">
          <thead><tr style="border-bottom:1px solid #cbd5e0;"><th>Producto</th><th>Descripción</th><th>Precio</th><th>Stock</th></tr></thead>
          <tbody>
            ${(prods || []).map(p => `
              <tr style="border-bottom:1px solid #edf2f7;">
                <td>${p.nombre}</td><td>${p.descripcion || '-'}</td><td>${fmtMoney(p.precio)}</td><td><strong>${p.stock}</strong></td>
              </tr>
            `).join('') || '<tr><td colspan="4" style="color:#718096;">Sin productos registrados.</td></tr>'}
          </tbody>
        </table>
      </div>

      <div class="card-panel">
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px; align-items:center;">
          <h4 style="margin:0;">Historial de Movimientos</h4>
          <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
            <input type="date" id="stkStart" class="form-input" style="width:auto;" />
            <input type="date" id="stkEnd" class="form-input" style="width:auto;" />
            <button id="expStkBtn" class="btn btn-secondary">Descargar Excel</button>
          </div>
        </div>
        <div style="margin-top:10px; font-size:13px;">
          ${(moves || []).map(m => `
            <div style="border-bottom:1px solid #edf2f7; padding:8px 0; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
              <div>
                <strong>${m.tipo.toUpperCase()}</strong> · ${m.datos_nuevos?.nombre || 'Producto'} (${m.cantidad_cambio > 0 ? '+' : ''}${m.cantidad_cambio})<br>
                <small style="color:#718096;">${fmtDate(m.solicitado_el)} · Estado: <strong>${m.estado}</strong> ${m.motivo_rechazo ? `(${m.motivo_rechazo})` : ''}</small>
              </div>
              ${isAdmin() && m.estado === 'pendiente' ? `
                <div style="display:flex; gap:6px;">
                  <button class="btn app-move-btn" data-id="${m.id}" style="padding:4px 10px;">Aprobar</button>
                  <button class="btn btn-secondary rej-move-btn" data-id="${m.id}" style="padding:4px 10px;">Rechazar</button>
                </div>
              ` : ''}
            </div>
          `).join('') || '<p style="color:#718096;">Sin movimientos aún.</p>'}
        </div>
      </div>
    `;

    const npForm = document.getElementById('newProdForm');
    if (npForm) {
      npForm.onsubmit = async (e) => {
        e.preventDefault();
        const nombre = document.getElementById('npNombre').value.trim();
        const precio = parseFloat(document.getElementById('npPrecio').value);
        const stock = parseInt(document.getElementById('npCant').value, 10);
        const descripcion = document.getElementById('npDesc').value.trim();

        await supabase.from('movimientos_stock').insert({
          emprendedor_id: state.user.id,
          tipo: 'ingreso',
          cantidad_cambio: stock,
          datos_nuevos: { nombre, precio, stock, descripcion },
          estado: 'pendiente'
        });
        alert('Solicitud enviada. Betty debe aprobarla para que aparezca en el stock.');
        renderInner(empId);
      };
    }

    bodyEl.querySelectorAll('.app-move-btn').forEach(btn => {
      btn.onclick = async () => {
        const move = (moves || []).find(x => x.id === btn.dataset.id);
        if (!move) return;
        const d = move.datos_nuevos || {};
        if (move.tipo === 'ingreso' && !move.producto_id) {
          await supabase.from('productos_showroom').insert({
            emprendedor_id: move.emprendedor_id,
            nombre: d.nombre,
            precio: d.precio,
            stock: d.stock,
            descripcion: d.descripcion || ''
          });
        }
        await supabase.from('movimientos_stock').update({ estado: 'aprobado', resuelto_el: new Date().toISOString() }).eq('id', move.id);
        renderShell();
      };
    });

    bodyEl.querySelectorAll('.rej-move-btn').forEach(btn => {
      btn.onclick = async () => {
        const motivo = prompt('Motivo del rechazo (opcional):') || 'Sin motivo especificado';
        await supabase.from('movimientos_stock').update({
          estado: 'rechazado',
          motivo_rechazo: motivo,
          resuelto_el: new Date().toISOString()
        }).eq('id', btn.dataset.id);
        renderShell();
      };
    });

    document.getElementById('expStkBtn').onclick = () => {
      const s = document.getElementById('stkStart').value;
      const e = document.getElementById('stkEnd').value;
      const filtered = (moves || []).filter(m => {
        const dt = m.solicitado_el.slice(0, 10);
        return (!s || dt >= s) && (!e || dt <= e);
      });
      exportToExcel(filtered, 'Movimientos_Stock_Haruss.xlsx');
    };
  };

  container.innerHTML = `
    <div class="card-panel">
      <h3 style="margin-top:0;">Gestión de Stock</h3>
      ${isStaff() ? `
        <select id="stockEmpSelect" class="form-input">
          ${(emps || []).map(e => `<option value="${e.id}">${e.nombre_marca}</option>`).join('')}
        </select>
      ` : ''}
    </div>
    <div id="stockBody"></div>
  `;

  if (isStaff() && document.getElementById('stockEmpSelect')) {
    document.getElementById('stockEmpSelect').onchange = (e) => renderInner(e.target.value);
  }
  await renderInner(selectedEmpId);
};

// ==========================================
// 8. MÓDULO: VENTAS (BORRADO + DEVOLUCIÓN DE STOCK) Y CORTES (FECHA AUDITABLE + BORRADO PENDIENTES)
// ==========================================
const renderVentas = async (container) => {
  const { data: emps } = await supabase.from('emprendedores').select('id, nombre_marca').eq('estado', 'activo').order('nombre_marca');
  const empMap = Object.fromEntries((emps || []).map(e => [e.id, e.nombre_marca]));
  const filterEmpId = isStaff() ? null : state.user.id;

  let salesQuery = supabase.from('ventas_showroom').select('*').order('creado_el', { ascending: false });
  if (filterEmpId) salesQuery = salesQuery.eq('emprendedor_id', filterEmpId);
  const { data: sales, error: salesErr } = await salesQuery;
  if (salesErr) console.error('Error cargando ventas:', salesErr);

  let cortesQuery = supabase.from('cortes_showroom').select('*').order('creado_el', { ascending: false });
  if (filterEmpId) cortesQuery = cortesQuery.eq('emprendedor_id', filterEmpId);
  const { data: cortes, error: cortesErr } = await cortesQuery;
  if (cortesErr) console.error('Error cargando cortes:', cortesErr);

  const todayISO = new Date().toISOString().slice(0, 10);

  container.innerHTML = `
    ${isStaff() ? `
      <section class="card-panel">
        <h3 style="margin-top:0;">Registrar Venta</h3>
        <form id="posForm" style="display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:10px;">
          <input list="posEmps" id="posEmpInput" class="form-input" placeholder="Buscar emprendedor..." required />
          <datalist id="posEmps">${(emps || []).map(e => `<option value="${e.nombre_marca}"></option>`).join('')}</datalist>

          <select id="posProdSelect" class="form-input" required><option value="">Selecciona producto</option></select>
          <input type="number" id="posQty" class="form-input" min="1" value="1" placeholder="Cantidad" required />

          <select id="posMetodo" class="form-input">
            <option value="efectivo">Efectivo</option>
            <option value="transferencia">Transferencia</option>
            <option value="tarjeta">Tarjeta</option>
          </select>
          <input type="number" step="0.1" id="posComPct" class="form-input" placeholder="% Comisión tarjeta (ej. 3.5)" value="0" style="display:none;" />
          <button type="submit" class="btn">Registrar Venta</button>
        </form>
        <div id="posPreview" style="margin-top:8px; font-size:13px; font-weight:600;"></div>
      </section>
    ` : ''}

    <section class="card-panel">
      <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px; align-items:center;">
        <h3 style="margin:0;">Historial de Ventas</h3>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <input type="date" id="vStart" class="form-input" style="width:auto;" />
          <input type="date" id="vEnd" class="form-input" style="width:auto;" />
          <button id="expVentasBtn" class="btn btn-secondary">Descargar Excel</button>
        </div>
      </div>
      <div style="margin-top:10px; font-size:13px;">
        ${(sales || []).map(v => `
          <div style="border-bottom:1px solid #edf2f7; padding:8px 0; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <div>
              <strong>${v.producto_nombre}</strong> (x${v.cantidad}) · ${String(v.metodo_pago || '').toUpperCase()}
              ${v.comision_tarjeta_monto > 0 ? `<small>(+${fmtMoney(v.comision_tarjeta_monto)} comisión)</small>` : ''}
              — <strong>${fmtMoney(v.total_cobrado)}</strong>
              <br><small style="color:#718096;">${empMap[v.emprendedor_id] || 'Marca'} · ${fmtDate(v.creado_el)}</small>
            </div>
            ${isAdmin() ? `
              <button class="btn del-venta-btn"
                data-id="${v.id}"
                data-prod-id="${v.producto_id || ''}"
                data-prod-nombre="${String(v.producto_nombre).replace(/"/g, '&quot;')}"
                data-qty="${v.cantidad}"
                data-total="${fmtMoney(v.total_cobrado)}"
                style="background:#e53e3e; color:#fff; padding:4px 10px; font-size:11px;">Eliminar</button>
            ` : ''}
          </div>
        `).join('') || '<p style="color:#718096;">Sin ventas registradas.</p>'}
      </div>
    </section>

    <section class="card-panel">
      <h3 style="margin-top:0;">Cortes</h3>
      ${isAdmin() ? `
        <form id="corteNewForm" style="display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:8px; margin-bottom:14px;">
          <select id="corteEmp" class="form-input" required>
            ${(emps || []).map(e => `<option value="${e.id}">${e.nombre_marca}</option>`).join('')}
          </select>
          <input type="number" step="0.01" id="corteMonto" class="form-input" placeholder="Monto ($)" required />
          <input type="date" id="corteFecha" class="form-input" value="${todayISO}" required />
          <input type="text" id="corteNotas" class="form-input" placeholder="Notas (opcional)" />
          <button type="submit" class="btn">Marcar Corte</button>
        </form>
      ` : ''}
      ${(cortes || []).map(c => {
        const isPend = c.estado === 'pendiente_emprendedor';
        const marcaNombre = empMap[c.emprendedor_id] || 'Marca';
        return `
          <div style="border:1px solid ${isPend ? '#f6ad55' : '#e2e8f0'}; background:${isPend ? '#fffaf0' : '#fff'}; border-radius:8px; padding:10px; margin-bottom:8px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <div>
              <strong>${marcaNombre}</strong> · Corte: <strong>${fmtMoney(c.monto_total)}</strong><br>
              <small style="color:#4a5568;">Fecha de corte: <strong>${fmtOnlyDate(c.fecha_corte || c.creado_el)}</strong> · Registrado: ${fmtDate(c.creado_el)}</small><br>
              <small style="font-weight:700; color:${isPend ? '#c05621' : '#2f855a'};">${isPend ? 'PENDIENTE DE APROBACIÓN' : 'APROBADO'}</small>
              ${c.notas ? `<br><small style="color:#718096;">Nota: ${c.notas}</small>` : ''}
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              ${state.role === 'emprendedor' && isPend
                ? `<button class="btn app-corte-btn" data-id="${c.id}" style="padding:5px 12px;">Confirmar Recibido</button>`
                : ''}
              ${isAdmin() && isPend
                ? `<button class="btn del-corte-btn" data-id="${c.id}" data-marca="${marcaNombre}" data-monto="${fmtMoney(c.monto_total)}" data-fecha="${fmtOnlyDate(c.fecha_corte || c.creado_el)}" style="background:#e53e3e; color:#fff; padding:5px 10px; font-size:11px;">Eliminar</button>`
                : ''}
            </div>
          </div>
        `;
      }).join('') || '<p style="color:#718096;">Sin cortes registrados.</p>'}
    </section>
  `;

  if (isStaff()) {
    let loadedProds = [];
    const empInp = document.getElementById('posEmpInput');
    const prodSel = document.getElementById('posProdSelect');
    const metSel = document.getElementById('posMetodo');
    const comInp = document.getElementById('posComPct');

    empInp.onchange = async () => {
      const found = (emps || []).find(e => e.nombre_marca.toLowerCase() === empInp.value.trim().toLowerCase());
      if (!found) return;
      const { data } = await supabase.from('productos_showroom').select('*').eq('emprendedor_id', found.id).gt('stock', 0);
      loadedProds = data || [];
      prodSel.innerHTML = loadedProds.map(p => `<option value="${p.id}">${p.nombre} — ${fmtMoney(p.precio)} (Stock: ${p.stock})</option>`).join('') || '<option value="">Sin stock</option>';
    };

    metSel.onchange = () => {
      comInp.style.display = metSel.value === 'tarjeta' ? 'block' : 'none';
      if (metSel.value !== 'tarjeta') comInp.value = 0;
    };

    document.getElementById('posForm').onsubmit = async (e) => {
      e.preventDefault();
      const emp = (emps || []).find(x => x.nombre_marca.toLowerCase() === empInp.value.trim().toLowerCase());
      const prod = loadedProds.find(p => p.id === prodSel.value);
      const qty = parseInt(document.getElementById('posQty').value, 10);
      if (!emp || !prod) return alert('Selecciona emprendedor y producto válidos.');
      if (qty > prod.stock) return alert('Cantidad supera el stock disponible.');

      const subtotal = prod.precio * qty;
      const pct = metSel.value === 'tarjeta' ? parseFloat(comInp.value || 0) : 0;
      const comMonto = subtotal * (pct / 100);
      const total = subtotal + comMonto;

      const { error: vErr } = await supabase.from('ventas_showroom').insert({
        emprendedor_id: emp.id,
        producto_id: prod.id,
        producto_nombre: prod.nombre,
        cantidad: qty,
        precio_unitario: prod.precio,
        subtotal,
        metodo_pago: metSel.value,
        comision_tarjeta_pct: pct,
        comision_tarjeta_monto: comMonto,
        total_cobrado: total,
        registrado_por: state.profile.nombre
      });
      if (vErr) return alert('Error al registrar venta: ' + vErr.message);

      await supabase.from('productos_showroom').update({ stock: prod.stock - qty }).eq('id', prod.id);
      alert(`Venta registrada. Total cobrado: ${fmtMoney(total)}`);
      renderVentas(container);
    };
  }

  if (isAdmin()) {
    document.getElementById('corteNewForm').onsubmit = async (e) => {
      e.preventDefault();
      const empId = document.getElementById('corteEmp').value;
      const monto = parseFloat(document.getElementById('corteMonto').value);
      const fechaCorte = document.getElementById('corteFecha').value;
      const notas = document.getElementById('corteNotas').value.trim();

      const { error } = await supabase.from('cortes_showroom').insert({
        emprendedor_id: empId,
        monto_total: monto,
        fecha_corte: fechaCorte,
        notas: notas || null,
        estado: 'pendiente_emprendedor'
      });

      if (error) {
        alert('Error al registrar el corte: ' + error.message);
        return;
      }

      alert('Corte registrado y enviado al emprendedor para su aprobación.');
      await renderShell();
    };

    container.querySelectorAll('.del-corte-btn').forEach(btn => {
      btn.onclick = () => {
        showDoubleConfirm({
          title: 'Eliminar solicitud de corte',
          message: `¿Seguro que quieres eliminar el corte de "${btn.dataset.marca}" por ${btn.dataset.monto} (fecha ${btn.dataset.fecha})?`,
          warning: 'Solo se pueden eliminar cortes que aún no han sido aprobados por el emprendedor.',
          onConfirm: async () => {
            const { error } = await supabase
              .from('cortes_showroom')
              .delete()
              .eq('id', btn.dataset.id)
              .eq('estado', 'pendiente_emprendedor');
            if (error) return alert('Error al eliminar corte: ' + error.message);
            await renderShell();
          }
        });
      };
    });

    container.querySelectorAll('.del-venta-btn').forEach(btn => {
      btn.onclick = () => {
        const qty = parseInt(btn.dataset.qty, 10) || 0;
        const prodId = btn.dataset.prodId;
        const prodNombre = btn.dataset.prodNombre;

        showDoubleConfirm({
          title: 'Eliminar venta',
          message: `¿Seguro que quieres eliminar la venta de "${prodNombre}" (x${qty}) por ${btn.dataset.total}?`,
          warning: `Al eliminar esta venta se devolverán ${qty} ${qty === 1 ? 'pieza' : 'piezas'} al stock de "${prodNombre}".`,
          onConfirm: async () => {
            if (prodId && qty > 0) {
              const { data: prod } = await supabase
                .from('productos_showroom')
                .select('stock')
                .eq('id', prodId)
                .maybeSingle();
              if (prod) {
                await supabase
                  .from('productos_showroom')
                  .update({ stock: Number(prod.stock || 0) + qty })
                  .eq('id', prodId);
              }
            }
            const { error } = await supabase.from('ventas_showroom').delete().eq('id', btn.dataset.id);
            if (error) return alert('Error al eliminar venta: ' + error.message);
            await renderVentas(container);
          }
        });
      };
    });
  }

  container.querySelectorAll('.app-corte-btn').forEach(btn => {
    btn.onclick = async () => {
      const { error } = await supabase
        .from('cortes_showroom')
        .update({ estado: 'aprobado', aprobado_el: new Date().toISOString() })
        .eq('id', btn.dataset.id);
      if (error) return alert('Error al confirmar corte: ' + error.message);
      await renderShell();
    };
  });

  document.getElementById('expVentasBtn').onclick = () => {
    const s = document.getElementById('vStart').value;
    const e = document.getElementById('vEnd').value;
    const filtered = (sales || []).filter(v => {
      const dt = v.creado_el.slice(0, 10);
      return (!s || dt >= s) && (!e || dt <= e);
    });
    exportToExcel(filtered, 'Ventas_Haruss.xlsx');
  };
};

// ==========================================
// 9. MÓDULO ADMIN: APROBACIÓN, RENTAS Y ELIMINACIÓN
// ==========================================
const renderRegistros = async (container) => {
  const { data: emps } = await supabase
    .from('emprendedores')
    .select('*')
    .order('creado_el', { ascending: false });

  const all = emps || [];
  const pendientes = all.filter(e => !e.estado || e.estado.toLowerCase() === 'pendiente');
  const activos = all.filter(e => (e.estado || '').toLowerCase() === 'activo');
  const rechazados = all.filter(e => (e.estado || '').toLowerCase() === 'rechazado');

  container.innerHTML = `
    <section class="card-panel">
      <h3 style="margin-top:0;">Solicitudes Pendientes de Aprobación (${pendientes.length})</h3>
      ${pendientes.length === 0 ? '<p style="color:#718096; font-size:13px;">No hay solicitudes pendientes por revisar.</p>' : pendientes.map(e => `
        <div style="border:2px solid #f6ad55; border-radius:10px; padding:12px; margin-bottom:10px; background:#fffaf0;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div>
              <strong>${e.nombre_marca}</strong> · <span style="color:#c05621; font-weight:700;">PENDIENTE</span><br>
              <small>Giro: ${e.giro || '-'} | Producto: ${e.tipo_producto || '-'}${e.tipo_producto_otro ? ' (' + e.tipo_producto_otro + ')' : ''}</small><br>
              <small>Encargados: ${(e.encargados || []).join(', ') || '-'}</small>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button class="btn app-emp-btn" data-id="${e.id}" data-marca="${e.nombre_marca}">Verificar y Aprobar</button>
              <button class="btn btn-secondary rej-emp-btn" data-id="${e.id}">Rechazar</button>
              <button class="btn del-emp-btn" data-id="${e.id}" data-marca="${e.nombre_marca}" style="background:#e53e3e; color:#fff;">Eliminar</button>
            </div>
          </div>
        </div>
      `).join('')}
    </section>

    <section class="card-panel">
      <h3 style="margin-top:0;">Emprendedores Activos (${activos.length})</h3>
      ${activos.length === 0 ? '<p style="color:#718096; font-size:13px;">Aún no hay emprendedores activos.</p>' : activos.map(e => `
        <div style="border:1px solid #e2e8f0; border-radius:10px; padding:12px; margin-bottom:10px; background:#fff;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div>
              <strong>${e.nombre_marca}</strong> · <span style="color:#2f855a; font-weight:700;">ACTIVO</span><br>
              <small>Renta: Día ${e.dia_pago_renta || '-'} | Corte: Día ${e.dia_corte || '-'} | Visita c/2 sem: ${e.dia_visita || '-'}</small><br>
              <small>Encargados: ${(e.encargados || []).join(', ') || '-'}</small>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button class="btn btn-secondary tog-renta-btn" data-id="${e.id}" data-pagada="${e.renta_pagada_mes}">
                Renta: ${e.renta_pagada_mes ? 'PAGADA ✅' : 'PENDIENTE ❌'}
              </button>
              <button class="btn del-emp-btn" data-id="${e.id}" data-marca="${e.nombre_marca}" style="background:#e53e3e; color:#fff;">Eliminar</button>
            </div>
          </div>
        </div>
      `).join('')}
    </section>

    ${rechazados.length > 0 ? `
      <section class="card-panel">
        <h3 style="margin-top:0;">Rechazados (${rechazados.length})</h3>
        ${rechazados.map(e => `
          <div style="border:1px solid #feb2b2; border-radius:10px; padding:10px; margin-bottom:8px; background:#fff5f5; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <div>
              <strong>${e.nombre_marca}</strong> — <small>Motivo: ${e.motivo_rechazo || 'Sin especificar'}</small>
            </div>
            <button class="btn del-emp-btn" data-id="${e.id}" data-marca="${e.nombre_marca}" style="background:#e53e3e; color:#fff;">Eliminar</button>
          </div>
        `).join('')}
      </section>
    ` : ''}
  `;

  container.querySelectorAll('.app-emp-btn').forEach(btn => {
    btn.onclick = () => {
      const modal = document.createElement('div');
      modal.className = 'modal-bg';
      modal.innerHTML = `
        <div class="modal-card">
          <h3 style="margin-top:0;">Aprobar: ${btn.dataset.marca}</h3>
          <form id="appEmpForm">
            <div class="form-group">
              <label>Día de pago de renta (1-31)</label>
              <input type="number" id="aeRenta" class="form-input" min="1" max="31" required />
            </div>
            <div class="form-group">
              <label>Día de corte (1-31)</label>
              <input type="number" id="aeCorte" class="form-input" min="1" max="31" required />
            </div>
            <div class="form-group">
              <label>Día de visita (cada 2 semanas)</label>
              <select id="aeVisita" class="form-input" required>
                <option value="Lunes">Lunes</option>
                <option value="Martes">Martes</option>
                <option value="Miércoles">Miércoles</option>
                <option value="Jueves">Jueves</option>
                <option value="Viernes">Viernes</option>
                <option value="Sábado">Sábado</option>
                <option value="Domingo">Domingo</option>
              </select>
            </div>
            <div style="display:flex; gap:8px;">
              <button type="submit" class="btn" style="flex:1;">Aprobar Perfil</button>
              <button type="button" id="cancelAE" class="btn btn-secondary">Cancelar</button>
            </div>
          </form>
        </div>
      `;
      document.body.appendChild(modal);
      document.getElementById('cancelAE').onclick = () => modal.remove();
      document.getElementById('appEmpForm').onsubmit = async (e) => {
        e.preventDefault();
        const { error } = await supabase.from('emprendedores').update({
          estado: 'activo',
          dia_pago_renta: parseInt(document.getElementById('aeRenta').value, 10),
          dia_corte: parseInt(document.getElementById('aeCorte').value, 10),
          dia_visita: document.getElementById('aeVisita').value
        }).eq('id', btn.dataset.id);
        if (error) return alert('Error al aprobar: ' + error.message);
        modal.remove();
        renderShell();
      };
    };
  });

  container.querySelectorAll('.rej-emp-btn').forEach(btn => {
    btn.onclick = async () => {
      const motivo = prompt('Motivo de rechazo:') || 'Sin especificar';
      await supabase.from('emprendedores').update({ estado: 'rechazado', motivo_rechazo: motivo }).eq('id', btn.dataset.id);
      renderShell();
    };
  });

  container.querySelectorAll('.tog-renta-btn').forEach(btn => {
    btn.onclick = async () => {
      const current = btn.dataset.pagada === 'true';
      await supabase.from('emprendedores').update({ renta_pagada_mes: !current }).eq('id', btn.dataset.id);
      renderRegistros(container);
    };
  });

  container.querySelectorAll('.del-emp-btn').forEach(btn => {
    btn.onclick = () => {
      const marca = btn.dataset.marca;
      showDoubleConfirm({
        title: 'Eliminar emprendimiento',
        message: `¿Seguro que deseas eliminar a "${marca}"?`,
        warning: 'Se borrará su perfil, sus productos/stock y se liberarán sus espacios en los racks.',
        onConfirm: async () => {
          const { error } = await supabase.from('emprendedores').delete().eq('id', btn.dataset.id);
          if (error) return alert('Error al eliminar emprendimiento: ' + error.message);
          alert(`"${marca}" fue eliminado correctamente.`);
          renderShell();
        }
      });
    };
  });
};

// ==========================================
// 10. ARRANQUE DE LA APLICACIÓN
// ==========================================
const initApp = async () => {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    renderLogin();
    return;
  }

  initInactivityTimeout();
  state.user = session.user;
  const uid = session.user.id;
  const email = (session.user.email || '').toLowerCase();

  const { data: staff } = await supabase.from('perfiles_harus').select('*').or(`id.eq.${uid},correo.eq.${email}`).maybeSingle();
  if (staff) {
    state.profile = staff;
    state.role = staff.rol;
    renderShell();
    return;
  }

  const { data: emp } = await supabase.from('emprendedores').select('*').eq('id', uid).maybeSingle();
  if (emp) {
    state.profile = emp;
    state.role = 'emprendedor';
    renderShell();
    return;
  }

  renderLogin();
};

initApp();
