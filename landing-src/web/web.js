/* Funnyleads · web pública (18-12-2026).
   Las páginas son las del diseño «Funnyleads rebranding» tal cual; este archivo sólo las conecta con
   la aplicación, sin cambiar cómo se ven:
   · los enlaces entre páginas llevan a las rutas reales (/precios, /buscar-leads…) y «Entrar» /
     «Empieza gratis» al acceso y al alta;
   · «Soluciones», «Agentes IA» y «Formación» abren su menú desplegable (el del diseño);
   · el botón de Funny abre el chat de verdad de la aplicación;
   · los formularios (propuesta, partners) llegan al equipo.
   Se carga ANTES de funny-runtime.js: define window.FunnyNav, que el motor llama tras cada pintado. */
(function () {
  'use strict';
  var MENUS = {"soluciones": "<div style=\"border-top: 1px solid #ECECEE; background: #FAFAFA; padding: 40px 0 50px; box-shadow: 0 30px 60px rgba(11,11,30,.06)\">\n  <div style=\"max-width: 1240px; margin: 0 auto; padding: 0 32px; display: flex; gap: 70px; flex-wrap: wrap\">\n   <div><div style=\"font-size: 15px; color: #71717A; margin-bottom: 10px\">Por equipo</div><a href=\"/campanas\" style=\"display: block; font-size: 30px; font-weight: 600; letter-spacing: -.02em; padding: 6px 0\" target=\"_top\">Ventas</a><a href=\"/campanas\" style=\"display: block; font-size: 30px; font-weight: 600; letter-spacing: -.02em; padding: 6px 0\" target=\"_top\">Desarrollo de negocio</a><a href=\"/campanas\" style=\"display: block; font-size: 30px; font-weight: 600; letter-spacing: -.02em; padding: 6px 0\" target=\"_top\">Marketing</a><a href=\"/campanas\" style=\"display: block; font-size: 30px; font-weight: 600; letter-spacing: -.02em; padding: 6px 0\" target=\"_top\">Fundadores</a></div><div><div style=\"font-size: 15px; color: #71717A; margin-bottom: 10px\">Tipo de negocio</div><a href=\"/programa-partners\" style=\"display: block; width: fit-content; font-size: 18px; font-weight: 600; padding: 9px 12px; margin-left: -12px; border-radius: 10px; background: #EEF0FF; color: #1D33FD;\" target=\"_top\">Agencias</a><a href=\"/buscar-leads\" style=\"display: block; width: fit-content; font-size: 18px; font-weight: 600; padding: 9px 12px; margin-left: -12px; border-radius: 10px; \" target=\"_top\">Consultoras</a><a href=\"/buscar-leads\" style=\"display: block; width: fit-content; font-size: 18px; font-weight: 600; padding: 9px 12px; margin-left: -12px; border-radius: 10px; \" target=\"_top\">Freelancers</a><a href=\"/buscar-leads\" style=\"display: block; width: fit-content; font-size: 18px; font-weight: 600; padding: 9px 12px; margin-left: -12px; border-radius: 10px; \" target=\"_top\">SaaS</a></div><div><div style=\"font-size: 15px; color: #71717A; margin-bottom: 10px\">Servicio</div><a href=\"/cuentas-de-correo\" style=\"display: block; width: fit-content; font-size: 18px; font-weight: 600; padding: 9px 12px; margin-left: -12px; border-radius: 10px; \" target=\"_top\">Cuentas de correo</a><a href=\"/funny-verified\" style=\"display: flex; align-items: center; gap: 11px; width: fit-content; font-size: 18px; font-weight: 600; padding: 9px 12px; margin-left: -12px; border-radius: 10px\" target=\"_top\"><svg viewBox=\"0 0 100 100\" width=\"30\" height=\"30\" class=\"\" style=\"display: block; flex: none; \" aria-hidden=\"true\"><defs><linearGradient id=\"fvs7\" x1=\"0\" y1=\"1\" x2=\"1\" y2=\"0\"><stop offset=\"0\" stop-color=\"#00CFFF\"/><stop offset=\".38\" stop-color=\"#1D33FD\"/><stop offset=\".7\" stop-color=\"#6A1BFD\"/><stop offset=\"1\" stop-color=\"#D001FB\"/></linearGradient></defs><path d=\"M50.0 7.7A13.4 13.4 0 0 1 71.2 13.4A13.4 13.4 0 0 1 86.6 28.8A13.4 13.4 0 0 1 92.3 50.0A13.4 13.4 0 0 1 86.6 71.1A13.4 13.4 0 0 1 71.2 86.6A13.4 13.4 0 0 1 50.0 92.3A13.4 13.4 0 0 1 28.9 86.6A13.4 13.4 0 0 1 13.4 71.2A13.4 13.4 0 0 1 7.7 50.0A13.4 13.4 0 0 1 13.4 28.8A13.4 13.4 0 0 1 28.8 13.4A13.4 13.4 0 0 1 50.0 7.7Z\" fill=\"url(#fvs7)\"/><path d=\"M31 51.5l13 13L70 38\" fill=\"none\" stroke=\"#FFFFFF\" stroke-width=\"9.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg><span>Funny Verified<span style=\"display: block; font-size: 14px; font-weight: 500; color: #5F5F6B; margin-top: 1px\">Verificador de correos</span></span></a><a href=\"https://cal.com/xavier-falco-hszeeb/15min\" style=\"display: block; width: fit-content; font-size: 18px; font-weight: 600; padding: 9px 12px; margin-left: -12px; border-radius: 10px; \" target=\"_blank\" rel=\"noopener\">Formación 1:1</a><a href=\"/precios\" style=\"display: block; width: fit-content; font-size: 18px; font-weight: 600; padding: 9px 12px; margin-left: -12px; border-radius: 10px; \" target=\"_top\">Lo montamos por ti</a><a href=\"/precios\" style=\"display: block; width: fit-content; font-size: 18px; font-weight: 600; padding: 9px 12px; margin-left: -12px; border-radius: 10px; \" target=\"_top\">Empresas</a></div>\n   <a href=\"/formacion\" class=\"fhost\" style=\"margin-left: auto; width: 330px; height: 370px; border-radius: 26px; position: relative; overflow: hidden; color: #FFFFFF; background: radial-gradient(60% 60% at 100% 0%, #3D5BFF 0%, rgba(61,91,255,0) 70%), radial-gradient(70% 60% at 0% 100%, #D001FB 0%, rgba(208,1,251,0) 70%), linear-gradient(160deg, #1D33FD, #4B22F0 60%, #6A1BFD)\" target=\"_top\"><div class=\"faur\" aria-hidden=\"true\"><b class=\"am\"></b><b class=\"al\"></b><b class=\"a1\"></b><b class=\"a2\"></b><b class=\"a3\"></b><i class=\"s\" style=\"left: 5%; top: 43%; --dx: 2px; --dy: -66px; animation-delay: -1.7s; animation-duration: 6.2s\"></i><i style=\"left: 38%; top: 46%; --dx: 25px; --dy: -61px; animation-delay: -6.3s; animation-duration: 7.8s\"></i><i style=\"left: 77%; top: 53%; --dx: 5px; --dy: -41px; animation-delay: -2.3s; animation-duration: 8.4s\"></i><i class=\"s\" style=\"left: 9%; top: 63%; --dx: -5px; --dy: -30px; animation-delay: -5.0s; animation-duration: 6.2s\"></i><i style=\"left: 8%; top: 24%; --dx: -6px; --dy: -35px; animation-delay: -6.6s; animation-duration: 5.9s\"></i><i style=\"left: 63%; top: 13%; --dx: -15px; --dy: -45px; animation-delay: -6.6s; animation-duration: 6.3s\"></i><i class=\"s\" style=\"left: 18%; top: 43%; --dx: 10px; --dy: -26px; animation-delay: -3.1s; animation-duration: 8.8s\"></i><i style=\"left: 23%; top: 32%; --dx: 20px; --dy: -31px; animation-delay: -4.0s; animation-duration: 7.8s\"></i><i style=\"left: 9%; top: 85%; --dx: 20px; --dy: -32px; animation-delay: -0.4s; animation-duration: 9.0s\"></i><i class=\"s\" style=\"left: 22%; top: 53%; --dx: -8px; --dy: -34px; animation-delay: -4.7s; animation-duration: 8.0s\"></i><i style=\"left: 31%; top: 14%; --dx: -9px; --dy: -43px; animation-delay: -1.2s; animation-duration: 5.5s\"></i><i style=\"left: 30%; top: 17%; --dx: -18px; --dy: -31px; animation-delay: -1.4s; animation-duration: 6.1s\"></i><i class=\"s\" style=\"left: 39%; top: 24%; --dx: 16px; --dy: -57px; animation-delay: -5.9s; animation-duration: 8.8s\"></i><i style=\"left: 75%; top: 82%; --dx: -6px; --dy: -69px; animation-delay: -0.2s; animation-duration: 6.5s\"></i><i style=\"left: 62%; top: 64%; --dx: -7px; --dy: -67px; animation-delay: -5.7s; animation-duration: 6.0s\"></i><i class=\"s\" style=\"left: 78%; top: 74%; --dx: -12px; --dy: -68px; animation-delay: -4.4s; animation-duration: 6.2s\"></i></div>\n    <span style=\"position: absolute; left: 30px; top: 22px; width: 250px; height: 170px; background: #FFFFFF; border-radius: 14px; transform: rotate(-6deg); box-shadow: 0 20px 40px rgba(0,0,0,.2); display: block; padding: 14px; box-sizing: border-box\"><span style=\"display: block; font-size: 12px; font-weight: 700; color: #18181B\">Tu primera campaña</span><svg viewBox=\"0 0 220 110\" style=\"display: block; width: 100%; height: 110px; margin-top: 6px\" aria-hidden=\"true\"><path d=\"M0 95 C40 90 60 70 90 72 S150 40 220 30\" fill=\"none\" stroke=\"#1D33FD\" stroke-width=\"2\"/><path d=\"M0 100 C50 98 80 88 120 85 S180 70 220 66\" fill=\"none\" stroke=\"#D001FB\" stroke-width=\"2\"/><path d=\"M0 104 C60 103 100 100 140 97 S200 92 220 90\" fill=\"none\" stroke=\"#16A34A\" stroke-width=\"2\"/></svg></span>\n    <img src=\"assets/funnyleads-app-icon.png\" alt=\"\" style=\"position: absolute; left: 150px; top: 6px; width: 76px; height: 76px; transform: rotate(8deg); display: block\">\n    <span style=\"position: absolute; left: 24px; right: 24px; bottom: 24px; display: block\"><span style=\"display: block; font-size: 23px; font-weight: 700; line-height: 1.2\">Guía: tu primera campaña en 7 días</span><span style=\"display: block; font-size: 16px; margin-top: 8px; opacity: .95\">Paso a paso, con plantillas</span></span>\n   </a>\n  </div>\n </div>", "formacion": "<div style=\"border-top: 1px solid #ECECEE; background: #FAFAFA; padding: 40px 0 50px; box-shadow: 0 30px 60px rgba(11,11,30,.06)\">\n  <div style=\"max-width: 1240px; margin: 0 auto; padding: 0 32px; display: flex; gap: 50px; flex-wrap: wrap\">\n   <div style=\"flex: 0 1 300px; display: flex; flex-direction: column\">\n    <div style=\"font-size: 15px; color: #71717A\">Formación</div>\n    <div style=\"font-size: 32px; font-weight: 600; letter-spacing: -.02em; margin-top: 12px\">Aprende a conseguir clientes con cold email</div>\n    <div style=\"font-size: 19px; color: #52525B; line-height: 1.5; margin-top: 12px\">Tres guías y rutas en vídeo, de tu primera propuesta a un sistema que trabaja cada semana.</div>\n    <a href=\"/formacion\" style=\"margin-top: auto; align-self: flex-start; border: 1.5px solid #18181B; border-radius: 999px; padding: 12px 24px; font-size: 17px; font-weight: 600\" target=\"_top\">Ver toda la formación</a>\n   </div>\n   <div style=\"flex: 1 1 440px\">\n    <div style=\"font-size: 15px; color: #71717A; margin-bottom: 8px\">Guías</div>\n    <div style=\"display: flex; flex-direction: column; gap: 2px\"><a href=\"/formacion/propuestas-5m\" class=\"fm-row\" style=\"display: flex; align-items: center; gap: 14px; padding: 10px 12px; border-radius: 16px; color: #18181B\" target=\"_top\"><span class=\"bp-mini\" style=\"width: 46px; height: 64px; position: relative; overflow: hidden; padding: 0; background: none\"><span style=\"position: absolute; left: 0; top: 0; width: 244px; height: 340px; transform: scale(0.1885); transform-origin: 0 0\"><div class=\"bk-cv bkx\" style=\"background: radial-gradient(70% 55% at 50% 42%, #7E3BFF 0%, rgba(126,59,255,0) 70%), #5A16E0\">\n     <div class=\"bkx-top\"><img loading=\"lazy\" decoding=\"async\" src=\"assets/funnyleads-icono-app.png\" loading=\"lazy\" decoding=\"async\" alt=\"\"><span class=\"bkx-tag\">GUÍA 01</span></div>\n     <div class=\"bkx-l1\" style=\"font-size: 18px; color: #FFD86B\">PROPUESTAS DE</div>\n     <div class=\"bkx-l2\" style=\"font-size: 64px\">5M€</div>\n     <div class=\"bkx-obj\"><svg aria-hidden=\"true\" viewBox=\"0 0 200 128\">\n <defs>\n  <linearGradient id=\"bkxg1\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#FFE9A6\"/><stop offset=\".55\" stop-color=\"#F7C653\"/><stop offset=\"1\" stop-color=\"#E3A631\"/></linearGradient>\n  <linearGradient id=\"bkxg1h\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#FFFFFF\" stop-opacity=\".65\"/><stop offset=\"1\" stop-color=\"#FFFFFF\" stop-opacity=\"0\"/></linearGradient>\n </defs>\n <path d=\"M6 6 C20 22 26 40 44 63\" fill=\"none\" stroke=\"#F3ECFF\" stroke-width=\"1.6\" stroke-linecap=\"round\"/>\n <g transform=\"rotate(-11 104 70)\">\n  <path d=\"M48 38 H176 a9 9 0 0 1 9 9 V95 a9 9 0 0 1 -9 9 H48 L20 71 Z\" fill=\"url(#bkxg1)\" stroke=\"#C58B22\" stroke-width=\"1\"/>\n  <path d=\"M49 41 H175 a6 6 0 0 1 6 6 V62 H24 Z\" fill=\"url(#bkxg1h)\"/>\n  <path d=\"M52 45 H172 a5 5 0 0 1 5 5 V92 a5 5 0 0 1 -5 5 H52 L29 71 Z\" fill=\"none\" stroke=\"#8A5A0A\" stroke-opacity=\".35\" stroke-width=\"1\" stroke-dasharray=\"3 3\"/>\n  <circle cx=\"40\" cy=\"71\" r=\"6\" fill=\"#5A16E0\" stroke=\"#A86F12\" stroke-width=\"1.4\"/>\n  <text x=\"114\" y=\"80\" text-anchor=\"middle\" font-family=\"Figtree, Inter, sans-serif\" font-size=\"38\" font-weight=\"900\" fill=\"#4A2500\" letter-spacing=\"-1.5\">5M</text>\n  <text x=\"114\" y=\"93\" text-anchor=\"middle\" font-family=\"Figtree, Inter, sans-serif\" font-size=\"8.5\" font-weight=\"800\" fill=\"#6B3A06\" letter-spacing=\"1.6\">PROPUESTAS · 2026</text>\n </g>\n</svg></div>\n     <div class=\"bkx-by\">XAVI</div>\n     <div class=\"bkx-band\" style=\"background: #33098F\">Propuestas <b>tan claras y tan valiosas</b> que tu cliente quiera decir que sí</div>\n       </div></span></span><span style=\"flex: 1; min-width: 0\"><span style=\"display: flex; align-items: center; gap: 8px; flex-wrap: wrap\"><span style=\"font-size: 18px; font-weight: 600\">Propuestas de 5M€</span><span class=\"bp-pill bp-free\" style=\"font-size: 11.5px; padding: 3px 9px\">Gratis</span></span><span style=\"display: block; font-size: 15px; color: #71717A; margin-top: 3px\">Propuestas que tu cliente quiera aceptar</span></span></a><a href=\"/formacion/maquina-de-ventas\" class=\"fm-row\" style=\"display: flex; align-items: center; gap: 14px; padding: 10px 12px; border-radius: 16px; color: #18181B\" target=\"_top\"><span class=\"bp-mini\" style=\"width: 46px; height: 64px; position: relative; overflow: hidden; padding: 0; background: none\"><span style=\"position: absolute; left: 0; top: 0; width: 244px; height: 340px; transform: scale(0.1885); transform-origin: 0 0\"><div class=\"bk-cv bkx\" style=\"background: radial-gradient(70% 55% at 50% 42%, #3D57FF 0%, rgba(61,87,255,0) 70%), #1D33FD\">\n     <div class=\"bkx-top\"><img loading=\"lazy\" decoding=\"async\" src=\"assets/funnyleads-icono-app.png\" loading=\"lazy\" decoding=\"async\" alt=\"\"><span class=\"bkx-tag\">GUÍA 02</span></div>\n     <div class=\"bkx-l1\" style=\"font-size: 16.5px; color: #7FF6FF\">CREA TU MÁQUINA</div>\n     <div class=\"bkx-l2\" style=\"font-size: 35px\">DE VENTAS</div>\n     <div class=\"bkx-obj\"><svg aria-hidden=\"true\" viewBox=\"0 0 200 128\">\n <defs>\n  <linearGradient id=\"bkxg2\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#FFFFFF\"/><stop offset=\"1\" stop-color=\"#DCE2F2\"/></linearGradient>\n  <linearGradient id=\"bkxg2f\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#F4F6FC\"/><stop offset=\"1\" stop-color=\"#C9D1EA\"/></linearGradient>\n </defs>\n <g transform=\"rotate(7 100 74)\">\n  <rect x=\"34\" y=\"34\" width=\"132\" height=\"84\" rx=\"7\" fill=\"url(#bkxg2)\" stroke=\"#B9C2DE\" stroke-width=\"1\"/>\n  <path d=\"M35 116 L90 76 M165 116 L110 76\" stroke=\"#C3CBE4\" stroke-width=\"1.2\" fill=\"none\"/>\n  <path d=\"M35 36 L100 84 L165 36 Z\" fill=\"url(#bkxg2f)\" stroke=\"#B9C2DE\" stroke-width=\"1\" stroke-linejoin=\"round\"/>\n  <circle cx=\"100\" cy=\"76\" r=\"9\" fill=\"#1D33FD\"/><path d=\"M95.5 76.5 l3 3 l6 -6.5\" fill=\"none\" stroke=\"#FFFFFF\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n </g>\n <g transform=\"translate(104 6)\">\n  <rect width=\"92\" height=\"30\" rx=\"15\" fill=\"#FFFFFF\"/>\n  <circle cx=\"15\" cy=\"15\" r=\"9\" fill=\"#16A34A\"/><path d=\"M10.8 15.2 l2.8 2.8 l5.2 -5.6\" fill=\"none\" stroke=\"#FFFFFF\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n  <text x=\"29\" y=\"13\" font-family=\"Figtree, Inter, sans-serif\" font-size=\"8.5\" font-weight=\"800\" fill=\"#0B0B1E\">Reunión</text>\n  <text x=\"29\" y=\"23\" font-family=\"Figtree, Inter, sans-serif\" font-size=\"7.5\" font-weight=\"600\" fill=\"#52525B\">jueves · 10:00</text>\n </g>\n</svg></div>\n     <div class=\"bkx-by\">FUNNYLEADS</div>\n     <div class=\"bkx-band\" style=\"background: #0A1497\">El sistema que busca leads, escribe y <b>agenda reuniones cada semana</b></div>\n       </div></span></span><span style=\"flex: 1; min-width: 0\"><span style=\"display: flex; align-items: center; gap: 8px; flex-wrap: wrap\"><span style=\"font-size: 18px; font-weight: 600\">Crea una máquina de ventas</span><span class=\"bp-pill bp-lock\" style=\"font-size: 11.5px; padding: 3px 9px\"><svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"5\" y=\"11\" width=\"14\" height=\"10\" rx=\"2\"/><path d=\"M8 11V7a4 4 0 0 1 8 0v4\"/></svg>Clientes</span></span><span style=\"display: block; font-size: 15px; color: #71717A; margin-top: 3px\">Busca, escribe y agenda cada semana</span></span></a><a href=\"/formacion/mejora-tu-vida\" class=\"fm-row\" style=\"display: flex; align-items: center; gap: 14px; padding: 10px 12px; border-radius: 16px; color: #18181B\" target=\"_top\"><span class=\"bp-mini\" style=\"width: 46px; height: 64px; position: relative; overflow: hidden; padding: 0; background: none\"><span style=\"position: absolute; left: 0; top: 0; width: 244px; height: 340px; transform: scale(0.1885); transform-origin: 0 0\"><div class=\"bk-cv bkx\" style=\"background: radial-gradient(70% 55% at 50% 42%, #FF8A3D 0%, rgba(255,138,61,0) 70%), #FF6A1A\">\n     <div class=\"bkx-top\"><img loading=\"lazy\" decoding=\"async\" src=\"assets/funnyleads-icono-app.png\" loading=\"lazy\" decoding=\"async\" alt=\"\"><span class=\"bkx-tag\">GUÍA 03</span></div>\n     <div class=\"bkx-l1\" style=\"font-size: 20px; color: #3A0E00\">MEJORA TU</div>\n     <div class=\"bkx-l2\" style=\"font-size: 66px\">VIDA</div>\n     <div class=\"bkx-obj\"><svg aria-hidden=\"true\" viewBox=\"0 0 200 128\">\n <defs>\n  <linearGradient id=\"bkxg3\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"0\"><stop offset=\"0\" stop-color=\"#DCD4C8\"/><stop offset=\".32\" stop-color=\"#FFFFFF\"/><stop offset=\".7\" stop-color=\"#F1ECE4\"/><stop offset=\"1\" stop-color=\"#C9C0B2\"/></linearGradient>\n  <radialGradient id=\"bkxg3c\" cx=\".45\" cy=\".4\" r=\".7\"><stop offset=\"0\" stop-color=\"#8A4B25\"/><stop offset=\"1\" stop-color=\"#3A1C0C\"/></radialGradient>\n  <linearGradient id=\"bkxg3s\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#FFFFFF\"/><stop offset=\"1\" stop-color=\"#D9D1C4\"/></linearGradient>\n </defs>\n <path d=\"M86 30 c-7 -8 7 -12 0 -22 M100 27 c-7 -8 7 -12 0 -22 M114 30 c-7 -8 7 -12 0 -22\" fill=\"none\" stroke=\"#FFFFFF\" stroke-opacity=\".75\" stroke-width=\"2.6\" stroke-linecap=\"round\"/>\n <ellipse cx=\"100\" cy=\"114\" rx=\"62\" ry=\"11\" fill=\"url(#bkxg3s)\" stroke=\"#C7BDAE\" stroke-width=\"1\"/>\n <ellipse cx=\"100\" cy=\"112\" rx=\"38\" ry=\"6\" fill=\"#000000\" fill-opacity=\".10\"/>\n <path d=\"M134 58 c26 -2 28 36 0 38\" fill=\"none\" stroke=\"#D3CABD\" stroke-width=\"10\" stroke-linecap=\"round\"/>\n <path d=\"M134 58 c26 -2 28 36 0 38\" fill=\"none\" stroke=\"#FBF8F3\" stroke-width=\"5\" stroke-linecap=\"round\"/>\n <path d=\"M64 44 V100 c0 8 16 13 36 13 s36 -5 36 -13 V44 Z\" fill=\"url(#bkxg3)\"/>\n <ellipse cx=\"100\" cy=\"44\" rx=\"36\" ry=\"9\" fill=\"#E9E2D7\" stroke=\"#CFC5B6\" stroke-width=\"1\"/>\n <ellipse cx=\"100\" cy=\"45\" rx=\"31\" ry=\"6.5\" fill=\"url(#bkxg3c)\"/>\n <path d=\"M84 44 q10 -3 22 -1\" fill=\"none\" stroke=\"#C99A6E\" stroke-opacity=\".7\" stroke-width=\"1.4\" stroke-linecap=\"round\"/>\n <circle cx=\"100\" cy=\"80\" r=\"11\" fill=\"#FF6A1A\"/><path d=\"M95 78 q5 6 10 0\" fill=\"none\" stroke=\"#FFFFFF\" stroke-width=\"2.2\" stroke-linecap=\"round\"/>\n</svg></div>\n     <div class=\"bkx-by\">FUNNYLEADS</div>\n     <div class=\"bkx-band\" style=\"background: #B83A0A\">Con Funnyleads: delega lo repetitivo y <b>recupera tus tardes</b></div>\n       </div></span></span><span style=\"flex: 1; min-width: 0\"><span style=\"display: flex; align-items: center; gap: 8px; flex-wrap: wrap\"><span style=\"font-size: 18px; font-weight: 600\">Mejora tu vida con Funnyleads</span><span class=\"bp-pill bp-lock\" style=\"font-size: 11.5px; padding: 3px 9px\"><svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"5\" y=\"11\" width=\"14\" height=\"10\" rx=\"2\"/><path d=\"M8 11V7a4 4 0 0 1 8 0v4\"/></svg>Clientes</span></span><span style=\"display: block; font-size: 15px; color: #71717A; margin-top: 3px\">Delega lo repetitivo y recupera tiempo</span></span></a></div>\n    <div style=\"display: flex; gap: 26px; margin-top: 16px; padding: 14px 12px 0; border-top: 1px solid #ECECEE; flex-wrap: wrap\"><a href=\"/formacion#academia\" style=\"font-size: 16px; font-weight: 600; color: #18181B\" target=\"_top\">Rutas en vídeo</a><a href=\"/formacion\" style=\"font-size: 16px; font-weight: 600; color: #18181B\" target=\"_top\">Formación 1:1</a><a href=\"/programa-partners\" style=\"font-size: 16px; font-weight: 600; color: #18181B\" target=\"_top\">Certificado Partner</a></div>\n   </div>\n   <a href=\"/formacion/propuestas-5m\" class=\"fhost\" style=\"width: 290px; height: 410px; flex: none; border-radius: 26px; position: relative; overflow: hidden; color: #FFFFFF; background: radial-gradient(60% 60% at 100% 0%, #8E6BFF 0%, rgba(142,107,255,0) 70%), linear-gradient(170deg, #5A16E0, #33098F)\" target=\"_top\">\n    <img loading=\"lazy\" decoding=\"async\" src=\"/guias/p01.jpg\" alt=\"Portada de Propuestas de 5M€\" style=\"position: absolute; left: 50%; top: 26px; width: 168px; margin-left: -84px; border-radius: 6px 10px 10px 6px; box-shadow: 0 24px 44px rgba(0,0,0,.35); transform: rotate(-4deg)\">\n    <span style=\"position: absolute; left: 22px; right: 22px; bottom: 22px; display: block\">\n     <span class=\"bp-pill bp-free\" style=\"font-size: 12px\">Gratis · PDF</span>\n     <b style=\"display: block; font-size: 22px; margin-top: 10px; letter-spacing: -.02em; line-height: 1.15\">Propuestas de 5M€</b>\n     <span style=\"display: inline-flex; align-items: center; gap: 8px; margin-top: 12px; background: #FFFFFF; color: #0B0B1E; border-radius: 999px; padding: 9px 16px; font-size: 15px; font-weight: 700\">Descárgala gratis<svg viewBox=\"0 0 24 24\" width=\"17\" height=\"17\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M5 12h14M13 6l6 6-6 6\"/></svg></span>\n    </span>\n   </a>\n  </div>\n </div>", "agentes": "<div style=\"border-top: 1px solid #ECECEE; background: #FAFAFA; padding: 40px 0 50px; box-shadow: 0 30px 60px rgba(11,11,30,.06)\">\n  <div style=\"max-width: 1240px; margin: 0 auto; padding: 0 32px; display: flex; gap: 50px; flex-wrap: wrap\">\n   <div style=\"flex: 0 1 300px; display: flex; flex-direction: column\">\n    <div style=\"font-size: 15px; color: #71717A\">Agentes IA</div>\n    <div style=\"font-size: 32px; font-weight: 600; letter-spacing: -.02em; margin-top: 12px\">Tu equipo comercial siempre activo</div>\n    <div style=\"font-size: 19px; color: #52525B; line-height: 1.5; margin-top: 12px\">Agentes especializados que buscan leads, lanzan campañas, responden y agendan reuniones.</div>\n    <a href=\"/agentes-ia\" style=\"margin-top: auto; align-self: flex-start; border: 1.5px solid #18181B; border-radius: 999px; padding: 12px 24px; font-size: 17px; font-weight: 600\" target=\"_top\">Ver todos los agentes</a>\n   </div>\n   <div style=\"flex: 1 1 440px\">\n    <div style=\"font-size: 15px; color: #71717A; margin-bottom: 8px\">Agentes principales</div>\n    <div style=\"display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 40px\">\n     <a href=\"/funny-ia\" style=\"display: block; padding: 10px 0\" target=\"_top\"><span style=\"display: block; font-size: 19px; font-weight: 600\">Funny</span><span style=\"display: block; font-size: 15.5px; color: #71717A; margin-top: 2px\">Tu asistente de IA en Funnyleads</span></a>\n     <a href=\"/agentes-ia\" style=\"display: block; padding: 10px 0\" target=\"_top\"><span style=\"display: block; font-size: 19px; font-weight: 600\">Agente buscador</span><span style=\"display: block; font-size: 15.5px; color: #71717A; margin-top: 2px\">Encuentra prospectos con intención de compra</span></a>\n     <a href=\"/agentes-ia\" style=\"display: block; padding: 10px 0\" target=\"_top\"><span style=\"display: block; font-size: 19px; font-weight: 600\">Agente de respuestas</span><span style=\"display: block; font-size: 15.5px; color: #71717A; margin-top: 2px\">Responde y cualifica a escala</span></a>\n     <a href=\"/agentes-ia\" style=\"display: block; padding: 10px 0\" target=\"_top\"><span style=\"display: block; font-size: 19px; font-weight: 600\">Agente de entregabilidad</span><span style=\"display: block; font-size: 15.5px; color: #71717A; margin-top: 2px\">Mantiene tus emails en bandeja de entrada</span></a>\n     <a href=\"/agentes-ia\" style=\"display: block; padding: 10px 0\" target=\"_top\"><span style=\"display: block; font-size: 19px; font-weight: 600\">Agente de LinkedIn</span><span style=\"display: block; font-size: 15.5px; color: #71717A; margin-top: 2px\">Conecta y conversa por ti</span></a>\n     <a href=\"/agentes-ia\" style=\"display: block; padding: 10px 0\" target=\"_top\"><span style=\"display: block; font-size: 19px; font-weight: 600\">Agente de seguimiento</span><span style=\"display: block; font-size: 15.5px; color: #71717A; margin-top: 2px\">Persigue tus propuestas hasta cerrar</span></a>\n     <a href=\"/agentes-ia\" style=\"display: block; padding: 10px 0\" target=\"_top\"><span style=\"display: block; font-size: 19px; font-weight: 600\">Agente de reuniones</span><span style=\"display: block; font-size: 15.5px; color: #71717A; margin-top: 2px\">Agenda en tu Calendly sin idas y vueltas</span></a>\n     <a href=\"/agentes-ia\" style=\"display: block; padding: 10px 0\" target=\"_top\"><span style=\"display: block; font-size: 19px; font-weight: 600\">Agente web</span><span style=\"display: block; font-size: 15.5px; color: #71717A; margin-top: 2px\">Convierte visitas en conversaciones</span></a>\n    </div>\n   </div>\n   <a href=\"/agentes-ia\" class=\"fhost\" style=\"width: 290px; height: 410px; flex: none; border-radius: 26px; position: relative; overflow: hidden; color: #FFFFFF; background: radial-gradient(60% 60% at 100% 0%, #5E8FE0 0%, rgba(94,143,224,0) 70%), linear-gradient(170deg, #1D33FD, #5A1FF0 55%, #9A0EF5)\" target=\"_top\"><div class=\"faur\" aria-hidden=\"true\"><b class=\"am\"></b><b class=\"al\"></b><b class=\"a1\"></b><b class=\"a2\"></b><b class=\"a3\"></b><i class=\"s\" style=\"left: 5%; top: 89%; --dx: -7px; --dy: -49px; animation-delay: -3.4s; animation-duration: 8.5s\"></i><i style=\"left: 54%; top: 28%; --dx: 11px; --dy: -53px; animation-delay: -6.6s; animation-duration: 7.5s\"></i><i style=\"left: 12%; top: 86%; --dx: 28px; --dy: -55px; animation-delay: -6.3s; animation-duration: 5.6s\"></i><i class=\"s\" style=\"left: 71%; top: 18%; --dx: 2px; --dy: -51px; animation-delay: -5.4s; animation-duration: 5.4s\"></i><i style=\"left: 68%; top: 38%; --dx: -7px; --dy: -69px; animation-delay: -4.5s; animation-duration: 8.9s\"></i><i style=\"left: 63%; top: 63%; --dx: 23px; --dy: -66px; animation-delay: -3.8s; animation-duration: 6.1s\"></i><i class=\"s\" style=\"left: 73%; top: 71%; --dx: -8px; --dy: -26px; animation-delay: -6.2s; animation-duration: 8.4s\"></i><i style=\"left: 23%; top: 58%; --dx: 14px; --dy: -68px; animation-delay: -6.9s; animation-duration: 8.1s\"></i><i style=\"left: 45%; top: 36%; --dx: -14px; --dy: -44px; animation-delay: -0.1s; animation-duration: 7.1s\"></i><i class=\"s\" style=\"left: 4%; top: 80%; --dx: 25px; --dy: -38px; animation-delay: -5.4s; animation-duration: 8.4s\"></i><i style=\"left: 83%; top: 33%; --dx: -11px; --dy: -41px; animation-delay: -5.8s; animation-duration: 5.0s\"></i><i style=\"left: 77%; top: 41%; --dx: 0px; --dy: -45px; animation-delay: -3.9s; animation-duration: 8.3s\"></i><i class=\"s\" style=\"left: 56%; top: 90%; --dx: 0px; --dy: -35px; animation-delay: -0.7s; animation-duration: 5.1s\"></i><i style=\"left: 46%; top: 85%; --dx: -19px; --dy: -27px; animation-delay: -2.7s; animation-duration: 8.8s\"></i><i style=\"left: 9%; top: 10%; --dx: 4px; --dy: -51px; animation-delay: -0.2s; animation-duration: 7.5s\"></i><i class=\"s\" style=\"left: 76%; top: 23%; --dx: -12px; --dy: -43px; animation-delay: -1.0s; animation-duration: 7.5s\"></i></div>\n    <span style=\"position: absolute; left: 24px; top: 24px; right: -30px; height: 190px; background: #FFFFFF; border-radius: 14px; box-shadow: 0 20px 40px rgba(0,0,0,.15); display: block; padding: 14px; box-sizing: border-box; color: #18181B\"><span style=\"display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 700\"><img src=\"assets/funnyleads-app-icon.png\" alt=\"\" style=\"width: 18px; height: 18px\">Agentes</span><span style=\"display: block; font-size: 15px; font-weight: 600; margin-top: 12px\">Elige un agente</span><span style=\"display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-top: 10px\"><span style=\"border: 1px solid #ECECEE; border-radius: 8px; padding: 8px; font-size: 11px; font-weight: 600; display: flex; gap: 6px; align-items: center\"><img src=\"assets/funnyleads-icono-app.png\" alt=\"\" style=\"width: 18px; height: 18px\">Agente buscador</span><span style=\"border: 1px solid #ECECEE; border-radius: 8px; padding: 8px; font-size: 11px; font-weight: 600; display: flex; gap: 6px; align-items: center\"><img src=\"assets/funnyleads-icono-app.png\" alt=\"\" style=\"width: 18px; height: 18px\">Agente de respuestas</span><span style=\"border: 1px solid #ECECEE; border-radius: 8px; padding: 8px; font-size: 11px; font-weight: 600; display: flex; gap: 6px; align-items: center\"><img src=\"assets/funnyleads-icono-app.png\" alt=\"\" style=\"width: 18px; height: 18px\">Entregabilidad</span><span style=\"border: 1px solid #ECECEE; border-radius: 8px; padding: 8px; font-size: 11px; font-weight: 600; display: flex; gap: 6px; align-items: center\"><img src=\"assets/funnyleads-icono-app.png\" alt=\"\" style=\"width: 18px; height: 18px\">Reuniones</span></span></span>\n    <span style=\"position: absolute; left: 24px; right: 24px; bottom: 24px; display: block\"><span style=\"display: block; font-size: 23px; font-weight: 700; line-height: 1.2\">Crea tu motor de crecimiento con IA</span><span style=\"display: block; font-size: 15.5px; margin-top: 8px\">Combina agentes para buscar leads, escribir, responder y agendar.</span></span>\n   </a>\n  </div>\n </div>"};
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
    ['/campanas', 'Campañas'], ['/crm-ventas', 'CRM'], ['/cuentas-de-correo', 'Cuentas de correo'], ['/funny-verified', 'Funny Verified'],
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

  /* ── Idioma (28-12-2026): banderas de España y Reino Unido en el menú ─────────────────────────
     Cada página existe en los dos idiomas; scripts/build-landing.mjs deja en <html> su dirección en
     cada uno (data-fl-es / data-fl-en). La elección se recuerda para la próxima visita. */
  var FLAGS = {
    es: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#C60B1E" d="M0 0h24v24H0z"/><path fill="#FFC400" d="M0 6h24v12H0z"/></svg>',
    en: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#012169" d="M0 0h24v24H0z"/><path stroke="#fff" stroke-width="5" d="M0 0l24 24M24 0L0 24"/><path stroke="#C8102E" stroke-width="2" d="M0 0l24 24M24 0L0 24"/><path stroke="#fff" stroke-width="8" d="M12 0v24M0 12h24"/><path stroke="#C8102E" stroke-width="4.6" d="M12 0v24M0 12h24"/></svg>'
  };
  var LANGS = [['es', 'Español'], ['en', 'English']];
  var LANG = document.documentElement.lang === 'en' ? 'en' : 'es';
  function langLinks(withName) {
    return LANGS.map(function (l) {
      var on = l[0] === LANG;
      return '<a href="' + (document.documentElement.getAttribute('data-fl-' + l[0]) || '/') + '" lang="' + l[0] + '" hreflang="' + l[0] + '" data-fl-lang="' + l[0] + '"' +
        (on ? ' aria-current="true"' : '') + ' title="' + l[1] + '"' + (withName ? '' : ' aria-label="' + l[1] + '"') + '><i>' + FLAGS[l[0]] + '</i>' + (withName ? l[1] : '') + '</a>';
    }).join('');
  }
  function langSwitch() {
    var box = document.querySelector('header>nav~div');
    if (!box || box.querySelector('.fl-lang')) return;
    var d = document.createElement('div');
    d.className = 'fl-lang';
    d.setAttribute('role', 'group'); d.setAttribute('aria-label', 'Idioma');
    d.innerHTML = langLinks(false);
    box.insertBefore(d, box.firstChild);
  }
  function toggleMobile(btn) {
    var cur = document.querySelector('.fl-mnav');
    if (cur) { cur.parentNode.removeChild(cur); btn.innerHTML = BURGER; btn.setAttribute('aria-expanded', 'false'); return; }
    var here = parentPath();
    var nav = document.createElement('nav');
    nav.className = 'fl-mnav';
    nav.setAttribute('aria-label', 'Menú');
    nav.innerHTML = MOBILE_LINKS.map(function (l) {
      var on = l[0] === here || (l[0] === '/formacion' && here.indexOf('/formacion/') === 0);
      return '<a href="' + l[0] + '"' + (on ? ' aria-current="page"' : '') + '>' + l[1] + '</a>';
    }).join('') + '<a href="/auth" class="fl-mnav-login">Entrar</a>' +
      '<div class="fl-mlang" role="group" aria-label="Idioma">' + langLinks(true) + '</div>';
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
    if (orderBtn && orderBtn.textContent.indexOf('Pedir presupuesto') >= 0) { e.preventDefault(); e.stopPropagation(); pedirPresupuesto(); return; }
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
    // Banderas: se recuerda el idioma y se abre esta misma página en él.
    var lang = a.getAttribute('data-fl-lang');
    if (lang) { try { localStorage.setItem('fl:lang', lang); } catch (_) { /* sin almacenamiento */ } }
    var act = a.getAttribute('data-fl-go');
    if (act === 'chat') { e.preventDefault(); closeMenu(); var a1 = app(); if (a1) a1.openChat(); return; }
    if (act === 'next') { e.preventDefault(); scrollNext(a); return; }
    // Descargas (la guía en PDF): las hace el navegador, no el enrutador de la aplicación.
    if (a.hasAttribute('download')) { closeMenu(); return; }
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
      var anchor = document.getElementById(href.slice(hashAt + 1));
      if (anchor) anchor.scrollIntoView({ behavior: 'smooth', block: 'start' }); else goToForm();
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
    langSwitch();
    rellenarPedido();
    autoplayVideos();
    // Llegada desde otra página con /precios#propuesta: al formulario, una vez.
    if (!formAsked) {
      var h = '';
      try { h = window.parent.location.hash; } catch (_) { h = location.hash; }
      if (h === '#propuesta' && document.querySelector('form')) { formAsked = true; setTimeout(goToForm, 250); }
      // Llegada con un ancla de la página (p. ej. /formacion#academia desde el menú): baja hasta ella.
      else if (/^#[\w-]+$/.test(h) && h !== '#propuesta' && document.getElementById(h.slice(1))) {
        formAsked = true;
        setTimeout(function () { var t = document.getElementById(h.slice(1)); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 250);
      }
    }
    var a = app();
    if (a && a.ready) a.ready(document);
  };

  var st = document.createElement('style');
  st.textContent = '@keyframes flMenuIn{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}'
    + 'html.fl-chat-open .fchat{display:none!important}'
    + '.fl-menu a:hover{color:#1D33FD}'
    /* Menú de Formación: las portadas de las guías en pequeño (las mismas de la landing). */
    + '.fl-menu .bp-pill{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:5px 12px;font-size:13px;font-weight:800;letter-spacing:.02em} .fl-menu .bp-free{background:#E7F8EE;color:#067647} .fl-menu .bp-lock{background:#18181B;color:#FFFFFF} .fl-menu .bp-mini{width:74px;height:104px;border-radius:6px 10px 10px 6px;flex:none;display:flex;flex-direction:column;justify-content:center;align-items:center;color:#FFFFFF;font-weight:800;box-shadow:0 10px 20px rgba(11,11,30,.18);line-height:1} .fl-menu .bk-cv{position:absolute;inset:0;box-sizing:border-box;padding:20px 20px 16px 28px;border-radius:2px 6px 6px 2px;color:#FFFFFF;display:flex;flex-direction:column;overflow:hidden;transform:translateZ(40px);box-shadow:inset 0 0 0 1px rgba(255,255,255,.12),inset -2px 0 4px rgba(0,0,0,.10)} .fl-menu .bk-cv:before{content:"";position:absolute;left:7px;top:0;bottom:0;width:8px;background:linear-gradient(90deg,rgba(0,0,0,.22),rgba(255,255,255,.24) 45%,rgba(0,0,0,.12));pointer-events:none} .fl-menu .bk-cv:after{content:"";position:absolute;inset:0;background:linear-gradient(118deg,rgba(255,255,255,.22) 0%,rgba(255,255,255,0) 34%,rgba(0,0,0,0) 70%,rgba(0,0,0,.16) 100%),repeating-linear-gradient(90deg,rgba(255,255,255,.035) 0 1px,rgba(0,0,0,0) 1px 3px);pointer-events:none} .fl-menu .bk-cv>*{position:relative} .fl-menu .bkx{padding:14px 14px 0 24px!important;text-align:center} .fl-menu .bkx-top{display:flex;align-items:center;justify-content:space-between} .fl-menu .bkx-top img{width:20px;height:20px;border-radius:6px;display:block;box-shadow:0 3px 8px rgba(0,0,0,.22)} .fl-menu .bkx-tag{border:1.5px solid rgba(255,255,255,.92);border-radius:5px;padding:3px 7px 2px;font-size:9px;font-weight:800;letter-spacing:.14em;line-height:1.2} .fl-menu .bkx-l1{margin-top:14px;font-weight:800;letter-spacing:.02em;line-height:1;text-shadow:0 2px 0 rgba(0,0,0,.10)} .fl-menu .bkx-l2{margin-top:3px;font-weight:900;letter-spacing:-.03em;line-height:.92;color:#FFFFFF;text-shadow:0 3px 0 rgba(0,0,0,.12),0 10px 24px rgba(0,0,0,.18)} .fl-menu .bkx-obj{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;margin:0 -6px} .fl-menu .bkx-obj svg{display:block;width:100%;height:auto;max-height:100%;filter:drop-shadow(0 12px 12px rgba(0,0,0,.32))} .fl-menu .bkx-by{font-size:10.5px;font-weight:800;letter-spacing:.42em;padding-left:.42em;margin:2px 0 9px} .fl-menu .bkx-band{margin:0 -14px 0 -24px;padding:9px 14px 13px 24px;border-top:2px solid rgba(255,255,255,.9);font-size:9.6px;font-weight:600;line-height:1.38;letter-spacing:.015em;text-transform:uppercase} .fl-menu .bkx-band b{font-weight:900} .fl-menu .fm-row:hover{background:#FFFFFF;box-shadow:0 0 0 1px #ECECEE}'
    + '.fl-burger{display:none}'
    /* Banderas de idioma: la activa, con aro azul; en pantallas justas sólo se ve la otra (para cambiar). */
    + '.fl-lang{display:flex;align-items:center;gap:4px;padding:3px;border:1px solid #E4E4E7;border-radius:999px;background:#fff;flex:none}'
    + '.fl-lang a{display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;opacity:.55;transition:opacity .15s ease,background .15s ease}'
    + '.fl-lang a:hover,.fl-lang a:focus-visible{opacity:1;background:#F4F4F8}'
    + '.fl-lang a[aria-current]{opacity:1;background:#EEF0FF;box-shadow:inset 0 0 0 1.5px #1D33FD}'
    + '.fl-lang i,.fl-mlang i{display:block;width:20px;height:20px;border-radius:50%;overflow:hidden;flex:none;box-shadow:0 0 0 1px rgba(11,11,30,.12)}'
    + '.fl-lang svg,.fl-mlang svg{display:block;width:100%;height:100%}'
    /* Menú en una sola fila: «Entrar» y «Pide tu propuesta» a la altura de los enlaces, algo más separados.
       Por debajo de 820 px se usa el menú de móvil. */
    + '@media (min-width:820px){'
    +   'header{flex-wrap:nowrap!important}'
    +   'header>nav{flex-wrap:nowrap!important;white-space:nowrap;min-width:0}'
    +   'header>nav~div{flex:none;gap:10px!important;padding-left:20px}'
    +   'header>nav~div a{white-space:nowrap}'
    + '}'
    + '@media (min-width:1360px){header{max-width:1320px!important}}'
    + '@media (min-width:1480px){header>nav>a{padding:8px 10px!important}}'
    + '@media (min-width:820px) and (max-width:1479px){'
    +   'header{gap:14px!important;padding-left:24px!important;padding-right:24px!important}'
    +   'header>nav{margin-left:0!important;gap:0!important}'
    +   'header>nav>a{padding:8px 8px!important;font-size:15px}'
    +   'header>nav~div{gap:8px!important;padding-left:10px}'
    + '}'
    + '@media (min-width:820px) and (max-width:1239px){'
    +   '.fl-lang{padding:0;border:0;background:none}.fl-lang a{width:34px;height:34px;opacity:1}.fl-lang a[aria-current]{display:none}'
    +   'header>a:first-child{font-size:0!important;gap:0!important}'
    +   'header>nav>a{padding:7px 6px!important;font-size:14px}'
    + '}'
    + '@media (min-width:820px) and (max-width:1019px){header>nav~div a[href="/auth"]{display:none!important}}'
    + '@media (min-width:820px) and (max-width:959px){'
    +   'header{gap:8px!important}header>nav~div{gap:6px!important;padding-left:4px}'
    +   'header>nav>a{padding:6px 4px!important;font-size:13px}'
    +   'header>nav~div a.fbtn{padding:9px 12px!important;font-size:13px!important}'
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
    +   '.fl-lang{padding:0;border:0;background:none}.fl-lang a{width:42px;height:42px;opacity:1;border-radius:12px;border:1px solid #E4E4E7;background:#fff;box-sizing:border-box}.fl-lang a[aria-current]{display:none}'
    +   '.fl-lang i{width:22px;height:22px}'
    +   '.fl-mlang{display:flex;gap:8px;padding:8px 6px 4px}.fl-mlang a{flex:1;display:flex;align-items:center;justify-content:center;gap:9px;border:1px solid #ECECF2;font-size:15px}'
    +   '.fl-mlang a[aria-current]{box-shadow:inset 0 0 0 1.5px #1D33FD}'
    +   '.fl-mnav .fl-mnav-login{margin-top:6px;border-top:1px solid #F0F0F4;border-radius:0 0 12px 12px;color:#1D33FD;font-weight:600}'
    + '}'
    // En el teléfono no cabían nombre, bandera, botón y menú: queda el logo sin el nombre.
    + '@media (max-width:479px){header>a:first-child{font-size:0!important;gap:0!important}header>a:first-child img{width:34px!important}}';
  (document.head || document.documentElement).appendChild(st);
})();
