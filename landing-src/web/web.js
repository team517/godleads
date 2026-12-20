/* Funnyleads · web pública (18-12-2026).
   Las páginas son las del diseño «Funnyleads rebranding» tal cual; este archivo sólo las conecta con
   la aplicación, sin cambiar cómo se ven:
   · los enlaces entre páginas llevan a las rutas reales (/precios, /buscar-leads…) y «Entrar» /
     «Empieza gratis» al acceso y al alta;
   · «Soluciones» y «Agentes IA» abren su menú desplegable (el del diseño);
   · el botón de Funny abre el chat de verdad de la aplicación;
   · los formularios (propuesta, partners) llegan al equipo.
   Se carga ANTES de funny-runtime.js: define window.FunnyNav, que el motor llama tras cada pintado. */
(function () {
  'use strict';
  var MENUS = {"soluciones": "<div style=\"border-top: 1px solid #ECECEE; background: #FAFAFA; padding: 40px 0 50px; box-shadow: 0 30px 60px rgba(11,11,30,.06)\">\n  <div style=\"max-width: 1240px; margin: 0 auto; padding: 0 32px; display: flex; gap: 70px; flex-wrap: wrap\">\n   <div><div style=\"font-size: 15px; color: #71717A; margin-bottom: 10px\">Por equipo</div><a href=\"/campanas\" style=\"display: block; font-size: 30px; font-weight: 600; letter-spacing: -.02em; padding: 6px 0\" target=\"_top\">Ventas</a><a href=\"/campanas\" style=\"display: block; font-size: 30px; font-weight: 600; letter-spacing: -.02em; padding: 6px 0\" target=\"_top\">Desarrollo de negocio</a><a href=\"/campanas\" style=\"display: block; font-size: 30px; font-weight: 600; letter-spacing: -.02em; padding: 6px 0\" target=\"_top\">Marketing</a><a href=\"/campanas\" style=\"display: block; font-size: 30px; font-weight: 600; letter-spacing: -.02em; padding: 6px 0\" target=\"_top\">Fundadores</a></div><div><div style=\"font-size: 15px; color: #71717A; margin-bottom: 10px\">Tipo de negocio</div><a href=\"/programa-partners\" style=\"display: block; width: fit-content; font-size: 18px; font-weight: 600; padding: 9px 12px; margin-left: -12px; border-radius: 10px; background: #EEF0FF; color: #1D33FD;\" target=\"_top\">Agencias</a><a href=\"/buscar-leads\" style=\"display: block; width: fit-content; font-size: 18px; font-weight: 600; padding: 9px 12px; margin-left: -12px; border-radius: 10px; \" target=\"_top\">Consultoras</a><a href=\"/buscar-leads\" style=\"display: block; width: fit-content; font-size: 18px; font-weight: 600; padding: 9px 12px; margin-left: -12px; border-radius: 10px; \" target=\"_top\">Freelancers</a><a href=\"/buscar-leads\" style=\"display: block; width: fit-content; font-size: 18px; font-weight: 600; padding: 9px 12px; margin-left: -12px; border-radius: 10px; \" target=\"_top\">SaaS</a></div><div><div style=\"font-size: 15px; color: #71717A; margin-bottom: 10px\">Servicio</div><a href=\"/cuentas-de-correo\" style=\"display: block; width: fit-content; font-size: 18px; font-weight: 600; padding: 9px 12px; margin-left: -12px; border-radius: 10px; \" target=\"_top\">Cuentas de correo</a><a href=\"https://cal.com/xavier-falco-hszeeb/15min\" style=\"display: block; width: fit-content; font-size: 18px; font-weight: 600; padding: 9px 12px; margin-left: -12px; border-radius: 10px; \" target=\"_blank\" rel=\"noopener\">Formación 1:1</a><a href=\"/precios\" style=\"display: block; width: fit-content; font-size: 18px; font-weight: 600; padding: 9px 12px; margin-left: -12px; border-radius: 10px; \" target=\"_top\">Lo montamos por ti</a><a href=\"/precios\" style=\"display: block; width: fit-content; font-size: 18px; font-weight: 600; padding: 9px 12px; margin-left: -12px; border-radius: 10px; \" target=\"_top\">Empresas</a></div>\n   <a href=\"/formacion\" class=\"fhost\" style=\"margin-left: auto; width: 330px; height: 370px; border-radius: 26px; position: relative; overflow: hidden; color: #FFFFFF; background: radial-gradient(60% 60% at 100% 0%, #3D5BFF 0%, rgba(61,91,255,0) 70%), radial-gradient(70% 60% at 0% 100%, #D001FB 0%, rgba(208,1,251,0) 70%), linear-gradient(160deg, #1D33FD, #4B22F0 60%, #6A1BFD)\" target=\"_top\"><div class=\"faur\" aria-hidden=\"true\"><b class=\"am\"></b><b class=\"al\"></b><b class=\"a1\"></b><b class=\"a2\"></b><b class=\"a3\"></b><i class=\"s\" style=\"left: 5%; top: 43%; --dx: 2px; --dy: -66px; animation-delay: -1.7s; animation-duration: 6.2s\"></i><i style=\"left: 38%; top: 46%; --dx: 25px; --dy: -61px; animation-delay: -6.3s; animation-duration: 7.8s\"></i><i style=\"left: 77%; top: 53%; --dx: 5px; --dy: -41px; animation-delay: -2.3s; animation-duration: 8.4s\"></i><i class=\"s\" style=\"left: 9%; top: 63%; --dx: -5px; --dy: -30px; animation-delay: -5.0s; animation-duration: 6.2s\"></i><i style=\"left: 8%; top: 24%; --dx: -6px; --dy: -35px; animation-delay: -6.6s; animation-duration: 5.9s\"></i><i style=\"left: 63%; top: 13%; --dx: -15px; --dy: -45px; animation-delay: -6.6s; animation-duration: 6.3s\"></i><i class=\"s\" style=\"left: 18%; top: 43%; --dx: 10px; --dy: -26px; animation-delay: -3.1s; animation-duration: 8.8s\"></i><i style=\"left: 23%; top: 32%; --dx: 20px; --dy: -31px; animation-delay: -4.0s; animation-duration: 7.8s\"></i><i style=\"left: 9%; top: 85%; --dx: 20px; --dy: -32px; animation-delay: -0.4s; animation-duration: 9.0s\"></i><i class=\"s\" style=\"left: 22%; top: 53%; --dx: -8px; --dy: -34px; animation-delay: -4.7s; animation-duration: 8.0s\"></i><i style=\"left: 31%; top: 14%; --dx: -9px; --dy: -43px; animation-delay: -1.2s; animation-duration: 5.5s\"></i><i style=\"left: 30%; top: 17%; --dx: -18px; --dy: -31px; animation-delay: -1.4s; animation-duration: 6.1s\"></i><i class=\"s\" style=\"left: 39%; top: 24%; --dx: 16px; --dy: -57px; animation-delay: -5.9s; animation-duration: 8.8s\"></i><i style=\"left: 75%; top: 82%; --dx: -6px; --dy: -69px; animation-delay: -0.2s; animation-duration: 6.5s\"></i><i style=\"left: 62%; top: 64%; --dx: -7px; --dy: -67px; animation-delay: -5.7s; animation-duration: 6.0s\"></i><i class=\"s\" style=\"left: 78%; top: 74%; --dx: -12px; --dy: -68px; animation-delay: -4.4s; animation-duration: 6.2s\"></i></div>\n    <span style=\"position: absolute; left: 30px; top: 22px; width: 250px; height: 170px; background: #FFFFFF; border-radius: 14px; transform: rotate(-6deg); box-shadow: 0 20px 40px rgba(0,0,0,.2); display: block; padding: 14px; box-sizing: border-box\"><span style=\"display: block; font-size: 12px; font-weight: 700; color: #18181B\">Tu primera campaña</span><svg viewBox=\"0 0 220 110\" style=\"display: block; width: 100%; height: 110px; margin-top: 6px\" aria-hidden=\"true\"><path d=\"M0 95 C40 90 60 70 90 72 S150 40 220 30\" fill=\"none\" stroke=\"#1D33FD\" stroke-width=\"2\"/><path d=\"M0 100 C50 98 80 88 120 85 S180 70 220 66\" fill=\"none\" stroke=\"#D001FB\" stroke-width=\"2\"/><path d=\"M0 104 C60 103 100 100 140 97 S200 92 220 90\" fill=\"none\" stroke=\"#16A34A\" stroke-width=\"2\"/></svg></span>\n    <img src=\"assets/funnyleads-app-icon.png\" alt=\"\" style=\"position: absolute; left: 150px; top: 6px; width: 76px; height: 76px; transform: rotate(8deg); display: block\">\n    <span style=\"position: absolute; left: 24px; right: 24px; bottom: 24px; display: block\"><span style=\"display: block; font-size: 23px; font-weight: 700; line-height: 1.2\">Guía: tu primera campaña en 7 días</span><span style=\"display: block; font-size: 16px; margin-top: 8px; opacity: .95\">Paso a paso, con plantillas</span></span>\n   </a>\n  </div>\n </div>", "agentes": "<div style=\"border-top: 1px solid #ECECEE; background: #FAFAFA; padding: 40px 0 50px; box-shadow: 0 30px 60px rgba(11,11,30,.06)\">\n  <div style=\"max-width: 1240px; margin: 0 auto; padding: 0 32px; display: flex; gap: 50px; flex-wrap: wrap\">\n   <div style=\"flex: 0 1 300px; display: flex; flex-direction: column\">\n    <div style=\"font-size: 15px; color: #71717A\">Agentes IA</div>\n    <div style=\"font-size: 32px; font-weight: 600; letter-spacing: -.02em; margin-top: 12px\">Tu equipo comercial siempre activo</div>\n    <div style=\"font-size: 19px; color: #52525B; line-height: 1.5; margin-top: 12px\">Agentes especializados que buscan leads, lanzan campañas, responden y agendan reuniones.</div>\n    <a href=\"/agentes-ia\" style=\"margin-top: auto; align-self: flex-start; border: 1.5px solid #18181B; border-radius: 999px; padding: 12px 24px; font-size: 17px; font-weight: 600\" target=\"_top\">Ver todos los agentes</a>\n   </div>\n   <div style=\"flex: 1 1 440px\">\n    <div style=\"font-size: 15px; color: #71717A; margin-bottom: 8px\">Agentes principales</div>\n    <div style=\"display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 40px\">\n     <a href=\"/funny-ia\" style=\"display: block; padding: 10px 0\" target=\"_top\"><span style=\"display: block; font-size: 19px; font-weight: 600\">Funny</span><span style=\"display: block; font-size: 15.5px; color: #71717A; margin-top: 2px\">Tu asistente de IA en Funnyleads</span></a>\n     <a href=\"/agentes-ia\" style=\"display: block; padding: 10px 0\" target=\"_top\"><span style=\"display: block; font-size: 19px; font-weight: 600\">Agente buscador</span><span style=\"display: block; font-size: 15.5px; color: #71717A; margin-top: 2px\">Encuentra prospectos con intención de compra</span></a>\n     <a href=\"/agentes-ia\" style=\"display: block; padding: 10px 0\" target=\"_top\"><span style=\"display: block; font-size: 19px; font-weight: 600\">Agente de respuestas</span><span style=\"display: block; font-size: 15.5px; color: #71717A; margin-top: 2px\">Responde y cualifica a escala</span></a>\n     <a href=\"/agentes-ia\" style=\"display: block; padding: 10px 0\" target=\"_top\"><span style=\"display: block; font-size: 19px; font-weight: 600\">Agente de entregabilidad</span><span style=\"display: block; font-size: 15.5px; color: #71717A; margin-top: 2px\">Mantiene tus emails en bandeja de entrada</span></a>\n     <a href=\"/agentes-ia\" style=\"display: block; padding: 10px 0\" target=\"_top\"><span style=\"display: block; font-size: 19px; font-weight: 600\">Agente de LinkedIn</span><span style=\"display: block; font-size: 15.5px; color: #71717A; margin-top: 2px\">Conecta y conversa por ti</span></a>\n     <a href=\"/agentes-ia\" style=\"display: block; padding: 10px 0\" target=\"_top\"><span style=\"display: block; font-size: 19px; font-weight: 600\">Agente de seguimiento</span><span style=\"display: block; font-size: 15.5px; color: #71717A; margin-top: 2px\">Persigue tus propuestas hasta cerrar</span></a>\n     <a href=\"/agentes-ia\" style=\"display: block; padding: 10px 0\" target=\"_top\"><span style=\"display: block; font-size: 19px; font-weight: 600\">Agente de reuniones</span><span style=\"display: block; font-size: 15.5px; color: #71717A; margin-top: 2px\">Agenda en tu Calendly sin idas y vueltas</span></a>\n     <a href=\"/agentes-ia\" style=\"display: block; padding: 10px 0\" target=\"_top\"><span style=\"display: block; font-size: 19px; font-weight: 600\">Agente web</span><span style=\"display: block; font-size: 15.5px; color: #71717A; margin-top: 2px\">Convierte visitas en conversaciones</span></a>\n    </div>\n   </div>\n   <a href=\"/agentes-ia\" class=\"fhost\" style=\"width: 290px; height: 410px; flex: none; border-radius: 26px; position: relative; overflow: hidden; color: #FFFFFF; background: radial-gradient(60% 60% at 100% 0%, #5E8FE0 0%, rgba(94,143,224,0) 70%), linear-gradient(170deg, #1D33FD, #5A1FF0 55%, #9A0EF5)\" target=\"_top\"><div class=\"faur\" aria-hidden=\"true\"><b class=\"am\"></b><b class=\"al\"></b><b class=\"a1\"></b><b class=\"a2\"></b><b class=\"a3\"></b><i class=\"s\" style=\"left: 5%; top: 89%; --dx: -7px; --dy: -49px; animation-delay: -3.4s; animation-duration: 8.5s\"></i><i style=\"left: 54%; top: 28%; --dx: 11px; --dy: -53px; animation-delay: -6.6s; animation-duration: 7.5s\"></i><i style=\"left: 12%; top: 86%; --dx: 28px; --dy: -55px; animation-delay: -6.3s; animation-duration: 5.6s\"></i><i class=\"s\" style=\"left: 71%; top: 18%; --dx: 2px; --dy: -51px; animation-delay: -5.4s; animation-duration: 5.4s\"></i><i style=\"left: 68%; top: 38%; --dx: -7px; --dy: -69px; animation-delay: -4.5s; animation-duration: 8.9s\"></i><i style=\"left: 63%; top: 63%; --dx: 23px; --dy: -66px; animation-delay: -3.8s; animation-duration: 6.1s\"></i><i class=\"s\" style=\"left: 73%; top: 71%; --dx: -8px; --dy: -26px; animation-delay: -6.2s; animation-duration: 8.4s\"></i><i style=\"left: 23%; top: 58%; --dx: 14px; --dy: -68px; animation-delay: -6.9s; animation-duration: 8.1s\"></i><i style=\"left: 45%; top: 36%; --dx: -14px; --dy: -44px; animation-delay: -0.1s; animation-duration: 7.1s\"></i><i class=\"s\" style=\"left: 4%; top: 80%; --dx: 25px; --dy: -38px; animation-delay: -5.4s; animation-duration: 8.4s\"></i><i style=\"left: 83%; top: 33%; --dx: -11px; --dy: -41px; animation-delay: -5.8s; animation-duration: 5.0s\"></i><i style=\"left: 77%; top: 41%; --dx: 0px; --dy: -45px; animation-delay: -3.9s; animation-duration: 8.3s\"></i><i class=\"s\" style=\"left: 56%; top: 90%; --dx: 0px; --dy: -35px; animation-delay: -0.7s; animation-duration: 5.1s\"></i><i style=\"left: 46%; top: 85%; --dx: -19px; --dy: -27px; animation-delay: -2.7s; animation-duration: 8.8s\"></i><i style=\"left: 9%; top: 10%; --dx: 4px; --dy: -51px; animation-delay: -0.2s; animation-duration: 7.5s\"></i><i class=\"s\" style=\"left: 76%; top: 23%; --dx: -12px; --dy: -43px; animation-delay: -1.0s; animation-duration: 7.5s\"></i></div>\n    <span style=\"position: absolute; left: 24px; top: 24px; right: -30px; height: 190px; background: #FFFFFF; border-radius: 14px; box-shadow: 0 20px 40px rgba(0,0,0,.15); display: block; padding: 14px; box-sizing: border-box; color: #18181B\"><span style=\"display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 700\"><img src=\"assets/funnyleads-app-icon.png\" alt=\"\" style=\"width: 18px; height: 18px\">Agentes</span><span style=\"display: block; font-size: 15px; font-weight: 600; margin-top: 12px\">Elige un agente</span><span style=\"display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-top: 10px\"><span style=\"border: 1px solid #ECECEE; border-radius: 8px; padding: 8px; font-size: 11px; font-weight: 600; display: flex; gap: 6px; align-items: center\"><img src=\"assets/funnyleads-icono-app.png\" alt=\"\" style=\"width: 18px; height: 18px\">Agente buscador</span><span style=\"border: 1px solid #ECECEE; border-radius: 8px; padding: 8px; font-size: 11px; font-weight: 600; display: flex; gap: 6px; align-items: center\"><img src=\"assets/funnyleads-icono-app.png\" alt=\"\" style=\"width: 18px; height: 18px\">Agente de respuestas</span><span style=\"border: 1px solid #ECECEE; border-radius: 8px; padding: 8px; font-size: 11px; font-weight: 600; display: flex; gap: 6px; align-items: center\"><img src=\"assets/funnyleads-icono-app.png\" alt=\"\" style=\"width: 18px; height: 18px\">Entregabilidad</span><span style=\"border: 1px solid #ECECEE; border-radius: 8px; padding: 8px; font-size: 11px; font-weight: 600; display: flex; gap: 6px; align-items: center\"><img src=\"assets/funnyleads-icono-app.png\" alt=\"\" style=\"width: 18px; height: 18px\">Reuniones</span></span></span>\n    <span style=\"position: absolute; left: 24px; right: 24px; bottom: 24px; display: block\"><span style=\"display: block; font-size: 23px; font-weight: 700; line-height: 1.2\">Crea tu motor de crecimiento con IA</span><span style=\"display: block; font-size: 15.5px; margin-top: 8px\">Combina agentes para buscar leads, escribir, responder y agendar.</span></span>\n   </a>\n  </div>\n </div>"};
  var DEMO = 'https://cal.com/xavier-falco-hszeeb/15min';
  var ACTIVE = 'background: #EEF0FF; color: #1D33FD; font-weight: 600; border-radius: 10px; padding: 8px 12px';

  function app() { try { return window.parent !== window && window.parent.__flWeb ? window.parent.__flWeb : null; } catch (e) { return null; } }
  function closest(el, sel) { return el && el.closest ? el.closest(sel) : null; }

  /* ── Menús desplegables ─────────────────────────────────────────────────────────────── */
  var open = null; // { key, trigger, panel, style }
  var closeTimer = 0;
  function closeMenu() {
    clearTimeout(closeTimer);
    if (!open) return;
    if (open.panel.parentNode) open.panel.parentNode.removeChild(open.panel);
    if (open.trigger.isConnected) { open.trigger.setAttribute('style', open.style); open.trigger.setAttribute('aria-expanded', 'false'); }
    open = null;
  }
  function openMenu(key, trigger) {
    clearTimeout(closeTimer);
    if (open && open.key === key && open.trigger === trigger) return;
    closeMenu();
    var header = closest(trigger, 'header');
    if (!header || !MENUS[key]) return;
    var panel = document.createElement('div');
    panel.className = 'fl-menu';
    panel.setAttribute('data-fl-menu-panel', key);
    panel.innerHTML = MENUS[key];
    var r = header.getBoundingClientRect();
    panel.style.cssText = 'position:absolute;left:0;right:0;z-index:60;top:' + Math.round(r.bottom + window.scrollY) + 'px;font-family:Figtree,Inter,sans-serif;color:#18181B;animation:flMenuIn .18s ease both';
    panel.addEventListener('mouseenter', function () { clearTimeout(closeTimer); });
    panel.addEventListener('mouseleave', function () { closeLater(); });
    document.body.appendChild(panel);
    open = { key: key, trigger: trigger, panel: panel, style: trigger.getAttribute('style') || '' };
    trigger.setAttribute('style', ACTIVE);
    trigger.setAttribute('aria-expanded', 'true');
  }
  function closeLater() { clearTimeout(closeTimer); closeTimer = setTimeout(closeMenu, 220); }

  /* ── Menú del móvil (la barra se esconde por debajo de 820 px) ────────────────── */
  var MOBILE_LINKS = [
    ['/', 'Inicio'], ['/buscar-leads', 'Buscar leads'], ['/agentes-ia', 'Agentes IA'], ['/funny-ia', 'Funny IA'],
    ['/campanas', 'Campañas'], ['/crm-ventas', 'CRM'], ['/cuentas-de-correo', 'Cuentas de correo'],
    ['/precios', 'Precios'], ['/formacion', 'Formación'], ['/programa-partners', 'Partners'],
  ];
  var BURGER = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
  var CLOSE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  function mobileMenu() {
    var h = document.querySelector('header');
    if (!h || h.querySelector('.fl-burger')) return;
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'fl-burger';
    b.setAttribute('aria-label', 'Abrir el menú'); b.setAttribute('aria-expanded', 'false');
    b.innerHTML = BURGER;
    h.appendChild(b);
  }
  function toggleMobile(btn) {
    var cur = document.querySelector('.fl-mnav');
    if (cur) { cur.parentNode.removeChild(cur); btn.innerHTML = BURGER; btn.setAttribute('aria-expanded', 'false'); return; }
    var here = location.pathname.replace(/\/+$/, '') || '/';
    var page = document.documentElement.getAttribute('data-fl-page') || '';
    var nav = document.createElement('nav');
    nav.className = 'fl-mnav';
    nav.setAttribute('aria-label', 'Menú');
    nav.innerHTML = MOBILE_LINKS.map(function (l) {
      var on = l[0] === here || (page && l[0].indexOf(page) === 1);
      return '<a href="' + l[0] + '"' + (on ? ' aria-current="page"' : '') + '>' + l[1] + '</a>';
    }).join('') + '<a href="/auth" class="fl-mnav-login">Entrar</a>';
    var r = closest(btn, 'header').getBoundingClientRect();
    nav.style.top = Math.round(r.bottom + window.scrollY) + 'px';
    document.body.appendChild(nav);
    btn.innerHTML = CLOSE; btn.setAttribute('aria-expanded', 'true');
  }

  /* ── «Pide tu propuesta» (/precios#propuesta): baja al formulario ───────────────────────── */
  function parentPath() {
    try { return (window.parent.location.pathname || '/').replace(/\/+$/, '') || '/'; } catch (_) { return location.pathname; }
  }
  function goToForm() {
    var form = document.querySelector('form');
    if (!form) return false;
    var card = closest(form, '.pf-card') || form;
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    var first = form.querySelector('input[type="text"]');
    if (first) setTimeout(function () { try { first.focus({ preventScroll: true }); } catch (_) { first.focus(); } }, 450);
    return true;
  }
  var formAsked = false;

  /* ── Cuentas de correo: preguntar a Funny y pedir presupuesto ──────────────────────── */
  var PEDIDO_KEY = 'fl:propuesta';
  function askFunny(box) {
    var input = box ? box.querySelector('input') : null;
    var q = input ? String(input.value || '').trim() : '';
    var a = app();
    if (a) a.openChat(q || '¿Qué plan de cuentas de correo me conviene?');
  }
  function pedirPresupuesto() {
    var calc = document.getElementById('calc');
    if (!calc) return;
    var txt = function (sel) { var n = calc.querySelector(sel); return n ? String(n.textContent || '').replace(/\s+/g, ' ').trim() : ''; };
    var n = txt('.cu-step b') || '?';
    var prov = txt('.cu-seg button.on') || 'Google Workspace';
    var warm = !!calc.querySelector('.cu-sw.on');
    var doms = Math.ceil((parseInt(n, 10) || 0) / 3);
    var msg = 'Quiero presupuesto de cuentas de correo: ' + n + ' buzones de ' + prov + (doms ? ' (' + doms + ' dominios)' : '') +
      ', ' + (warm ? 'pre-calentadas' : 'sin pre-calentar') + '.';
    try { sessionStorage.setItem(PEDIDO_KEY, msg); } catch (_) { /* sin almacenamiento */ }
    var a = app();
    if (a) a.go('/precios#propuesta'); else location.href = '/precios#propuesta';
  }
  /** En /precios: el pedido del configurador aparece ya escrito en «¿Qué quieres conseguir?». */
  function rellenarPedido() {
    var msg = null;
    try { msg = sessionStorage.getItem(PEDIDO_KEY); } catch (_) { return; }
    if (!msg) return;
    var area = document.querySelector('form textarea');
    if (!area) return;
    try { sessionStorage.removeItem(PEDIDO_KEY); } catch (_) { /* nada */ }
    if (String(area.value || '').trim()) return;
    area.value = msg;
    area.dispatchEvent(new Event('input', { bubbles: true }));
    area.dispatchEvent(new Event('change', { bubbles: true }));
  }
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.isComposing) return;
    var box = closest(e.target, '.cu-ask');
    if (box && e.target.tagName === 'INPUT') { e.preventDefault(); e.stopPropagation(); askFunny(box); }
  }, true);

  /* ── Enlaces y botones ──────────────────────────────────────────────────────────────── */
  function scrollNext(from) {
    var sec = closest(from, 'section');
    var next = sec ? sec.nextElementSibling : null;
    while (next && next.offsetHeight < 40) next = next.nextElementSibling;
    if (next) next.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    var t = e.target;
    // El botón de Funny (y su saludo) abre el chat de la aplicación.
    if (closest(t, '.fchat-btn, .fchat-tease')) {
      var a0 = app();
      if (a0) { e.preventDefault(); e.stopPropagation(); a0.openChat(); }
      return;
    }
    // «¿Qué plan de cuentas me conviene?» (Cuentas de correo): la pregunta va al chat de verdad.
    var askBtn = closest(t, '.cu-ask button');
    if (askBtn) { e.preventDefault(); e.stopPropagation(); askFunny(closest(askBtn, '.cu-ask')); return; }
    // «Pedir presupuesto» del configurador: el pedido va al formulario de propuesta, ya escrito.
    var orderBtn = closest(t, '#calc button');
    if (orderBtn && /Pedir presupuesto/.test(orderBtn.textContent || '')) { e.preventDefault(); e.stopPropagation(); pedirPresupuesto(); return; }
    var burger = closest(t, '.fl-burger');
    if (burger) { e.preventDefault(); e.stopPropagation(); toggleMobile(burger); return; }
    var trigger = closest(t, '[data-fl-menu]');
    if (trigger) {
      e.preventDefault(); e.stopPropagation();
      if (open && open.trigger === trigger) closeMenu(); else openMenu(trigger.getAttribute('data-fl-menu'), trigger);
      return;
    }
    var a = closest(t, 'a[href]');
    if (!a) { if (open && !closest(t, '.fl-menu')) closeMenu(); return; }
    var act = a.getAttribute('data-fl-go');
    if (act === 'chat') { e.preventDefault(); closeMenu(); var a1 = app(); if (a1) a1.openChat(); return; }
    if (act === 'next') { e.preventDefault(); scrollNext(a); return; }
    var href = a.getAttribute('href') || '';
    // Anclas de la misma página (#calc…): la página va dentro de un marco, así que se baja a mano.
    if (/^#[\w-]+$/.test(href)) {
      var dest = document.getElementById(href.slice(1));
      if (dest) { e.preventDefault(); closeMenu(); dest.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      return;
    }
    var hashAt = href.indexOf('#');
    if (hashAt > 0 && /^\/(?!\/)/.test(href) && (href.slice(0, hashAt).replace(/\/+$/, '') || '/') === parentPath()) {
      e.preventDefault(); closeMenu();
      var mn = document.querySelector('.fl-mnav'); var bb = document.querySelector('.fl-burger');
      if (mn && bb) toggleMobile(bb);
      goToForm();
      return;
    }
    if (/^\/(?!\/)/.test(href)) {
      closeMenu();
      var a2 = app();
      if (a2) { e.preventDefault(); a2.go(href); }
    }
  }, true);
  document.addEventListener('mouseover', function (e) {
    var trigger = closest(e.target, '[data-fl-menu]');
    if (trigger && window.matchMedia('(hover: hover) and (min-width: 901px)').matches) openMenu(trigger.getAttribute('data-fl-menu'), trigger);
  });
  document.addEventListener('mouseout', function (e) {
    if (!open) return;
    var to = e.relatedTarget;
    if (closest(e.target, '[data-fl-menu]') && !closest(to, '.fl-menu') && !closest(to, '[data-fl-menu]')) closeLater();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMenu(); });
  window.addEventListener('resize', closeMenu);

  /* ── Formularios ────────────────────────────────────────────────────────────────────── */
  function clearErrors(form) {
    [].forEach.call(form.querySelectorAll('.fl-err'), function (n) { n.parentNode.removeChild(n); });
    [].forEach.call(form.querySelectorAll('[aria-invalid]'), function (n) { n.removeAttribute('aria-invalid'); n.style.borderColor = ''; });
  }
  function fail(form, input, msg) {
    if (input) { input.setAttribute('aria-invalid', 'true'); input.style.borderColor = '#DC2626'; input.focus(); }
    var p = document.createElement('p');
    p.className = 'fl-err'; p.setAttribute('role', 'alert');
    p.style.cssText = 'margin:10px 0 0;font-size:14px;color:#B42318;text-align:center';
    p.textContent = msg;
    var btn = form.querySelector('button[type="submit"], button:not([type])');
    (btn && btn.parentNode ? btn.parentNode : form).insertBefore(p, btn ? btn.nextSibling : null);
  }
  function chips(form) {
    var on = form.querySelectorAll('.pf-chip.on');
    return [].map.call(on, function (c) { return (c.textContent || '').replace(/^[\s✓+]+/, '').trim(); }).filter(Boolean);
  }
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || form.tagName !== 'FORM') return;
    var page = document.documentElement.getAttribute('data-fl-page') || '';
    var texts = form.querySelectorAll('input[type="text"]');
    var nameIn = texts[0] || null, companyIn = texts[1] || null;
    var emailIn = form.querySelector('input[type="email"]');
    var webIn = form.querySelector('input[type="url"]');
    var sel = form.querySelector('select');
    var area = form.querySelector('textarea');
    var trap = form.querySelector('input[name="fax"]');
    var v = function (n) { return n ? String(n.value || '').trim() : ''; };
    clearErrors(form);
    if (trap && v(trap)) { e.preventDefault(); return; }
    if (v(nameIn).length < 2) { e.preventDefault(); e.stopImmediatePropagation(); fail(form, nameIn, 'Escribe tu nombre.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v(emailIn))) { e.preventDefault(); e.stopImmediatePropagation(); fail(form, emailIn, 'Escribe un email válido.'); return; }
    var a = app();
    if (!a) { e.preventDefault(); e.stopImmediatePropagation(); fail(form, null, 'Abre esta página en funnyleads.com para enviarlo.'); return; }
    e.preventDefault();
    a.request({
      page: page,
      name: v(nameIn), email: v(emailIn), company: v(companyIn), web: v(webIn),
      select: v(sel), message: v(area), chips: chips(form),
    });
    // El propio diseño enseña después su «¡Recibido!».
  }, true);

  /* ── Vídeos en bucle que arrancan solos ──────────────────────────────────────────────── */
  // <video data-fl-autoplay>: se reproduce (sin sonido, en bucle) cuando está a la vista y se pausa
  // fuera de ella; vuelve a arrancar solo al volver a la pestaña o si el navegador lo para.
  var seenVideos = typeof WeakSet === 'function' ? new WeakSet() : null;
  var videoIO = null;
  function playVideo(v) {
    v.muted = true; v.defaultMuted = true; v.loop = true; v.playsInline = true;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
    if (v.preload !== 'auto') v.preload = 'auto';
    var p = v.play();
    if (p && p.catch) p.catch(function () { /* el navegador lo bloquea hasta el primer toque */ });
  }
  function inView(v) {
    var r = v.getBoundingClientRect();
    return r.bottom > -700 && r.top < (window.innerHeight || 800) + 700 && r.width > 0;
  }
  function autoplayVideos() {
    var vids = document.querySelectorAll('video[data-fl-autoplay]');
    [].forEach.call(vids, function (v) {
      if (seenVideos && seenVideos.has(v)) return;
      if (seenVideos) seenVideos.add(v);
      v.addEventListener('pause', function () { if (!document.hidden && inView(v) && !v.ended) setTimeout(function () { if (v.paused && inView(v)) playVideo(v); }, 400); });
      v.addEventListener('ended', function () { v.currentTime = 0; playVideo(v); });
      if (window.IntersectionObserver) {
        if (!videoIO) videoIO = new IntersectionObserver(function (es) {
          es.forEach(function (e) { if (e.isIntersecting) playVideo(e.target); else if (!e.target.paused) e.target.pause(); });
        }, { rootMargin: '700px 0px' }); // empieza a cargar y a reproducirse un poco antes de entrar en pantalla
        videoIO.observe(v);
      } else playVideo(v);
    });
  }
  function resumeVideos() {
    [].forEach.call(document.querySelectorAll('video[data-fl-autoplay]'), function (v) { if (v.paused && inView(v)) playVideo(v); });
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) resumeVideos(); });
  ['touchstart', 'pointerdown', 'scroll'].forEach(function (ev) { window.addEventListener(ev, resumeVideos, { passive: true }); });

  /* ── Tras cada pintado del motor ────────────────────────────────────────────────────── */
  window.FunnyNav = function () {
    if (open && !open.trigger.isConnected) { if (open.panel.parentNode) open.panel.parentNode.removeChild(open.panel); open = null; }
    // «tuempresa.com» (lo que pide el propio campo) no es una URL para el navegador, que bloqueaba
    // el envío: la validación la hace el submit de arriba (nombre y email).
    [].forEach.call(document.querySelectorAll('form'), function (f) { f.noValidate = true; });
    mobileMenu();
    rellenarPedido();
    autoplayVideos();
    // Llegada desde otra página con /precios#propuesta: al formulario, una vez.
    if (!formAsked) {
      var h = '';
      try { h = window.parent.location.hash; } catch (_) { h = location.hash; }
      if (h === '#propuesta' && document.querySelector('form')) { formAsked = true; setTimeout(goToForm, 250); }
    }
    var a = app();
    if (a && a.ready) a.ready(document);
  };

  var st = document.createElement('style');
  st.textContent = '@keyframes flMenuIn{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}'
    + 'html.fl-chat-open .fchat{display:none!important}'
    + '.fl-menu a:hover{color:#1D33FD}'
    + '.fl-burger{display:none}'
    /* Menú en una sola fila: «Entrar» y «Pide tu propuesta» a la altura de los enlaces, algo más separados.
       Por debajo de 820 px se usa el menú de móvil. */
    + '@media (min-width:820px){'
    +   'header{flex-wrap:nowrap!important}'
    +   'header>nav{flex-wrap:nowrap!important;white-space:nowrap;min-width:0}'
    +   'header>nav~div{flex:none;gap:14px!important;padding-left:28px}'
    +   'header>nav~div a{white-space:nowrap}'
    + '}'
    + '@media (min-width:1360px){header{max-width:1320px!important}}'
    + '@media (min-width:820px) and (max-width:1359px){'
    +   'header{gap:14px!important;padding-left:24px!important;padding-right:24px!important}'
    +   'header>nav{margin-left:0!important;gap:0!important}'
    +   'header>nav>a{padding:8px 8px!important;font-size:15px}'
    +   'header>nav~div{gap:10px!important;padding-left:12px}'
    + '}'
    + '@media (min-width:820px) and (max-width:1169px){'
    +   'header>a:first-child{font-size:0!important;gap:0!important}'
    +   'header>nav>a{padding:7px 6px!important;font-size:14px}'
    + '}'
    + '@media (min-width:820px) and (max-width:1019px){header>nav~div a[href="/auth"]{display:none!important}}'
    + '@media (min-width:820px) and (max-width:959px){'
    +   'header>nav>a{padding:6px 4px!important;font-size:13px}'
    +   'header>nav~div a.fbtn{padding:9px 14px!important;font-size:14px!important}'
    + '}'
    + '@media (max-width:819px){'
    +   'header{flex-wrap:nowrap!important;gap:10px!important;padding:16px 18px!important;justify-content:space-between}'
    +   'header>nav{display:none!important}'
    +   'header>nav~div{margin-left:auto}'
    +   'header>div a[href="/auth"]{display:none!important}'
    +   'header>div a.fbtn{padding:10px 16px!important;font-size:15px!important;white-space:nowrap}'
    +   '.fl-burger{display:flex;align-items:center;justify-content:center;width:42px;height:42px;flex:none;border:1px solid #E4E4E7;background:#fff;border-radius:12px;color:#18181B;cursor:pointer}'
    +   '.fl-mnav{position:absolute;left:12px;right:12px;z-index:70;display:flex;flex-direction:column;padding:8px;background:#fff;border:1px solid #ECECF2;border-radius:18px;box-shadow:0 16px 34px rgba(29,51,253,.12);font-family:Figtree,Inter,sans-serif;animation:flMenuIn .18s ease both}'
    +   '.fl-mnav a{padding:13px 14px;border-radius:12px;font-size:17px;font-weight:500;color:#18181B;text-decoration:none}'
    +   '.fl-mnav a[aria-current]{background:#EEF0FF;color:#1D33FD;font-weight:600}'
    +   '.fl-mnav .fl-mnav-login{margin-top:6px;border-top:1px solid #F0F0F4;border-radius:0 0 12px 12px;color:#1D33FD;font-weight:600}'
    + '}';
  (document.head || document.documentElement).appendChild(st);
})();
