/* Funnyleads · mini runtime para las páginas exportadas.
   Interpreta las plantillas del diseño: {{ ruta }}, <sc-if value>, <sc-for list as>, on*="{{ fn }}"
   y la clase Component (renderVals / state / setState / componentDidMount). Sin dependencias. */
(function () {
  function get(scope, path) {
    path = path.trim(); var neg = false;
    if (path[0] === '!') { neg = true; path = path.slice(1).trim(); }
    var v;
    if (path === 'true') v = true; else if (path === 'false') v = false;
    else if (/^-?\d+(\.\d+)?$/.test(path)) v = +path;
    else { v = scope; var parts = path.split('.'); for (var i = 0; i < parts.length; i++) { if (v == null) { v = undefined; break; } v = v[parts[i]]; } }
    return neg ? !v : v;
  }
  var ONE = /^\s*\{\{([^}]*)\}\}\s*$/, HOLE = /\{\{([^}]*)\}\}/g;
  function interp(str, scope) {
    var m = str.match(ONE); if (m) return get(scope, m[1]);
    return str.replace(HOLE, function (_, p) { var v = get(scope, p); return v == null || v === false ? '' : String(v); });
  }
  var EVT = { onclick: 'click', onchange: null, onsubmit: 'submit', ondragstart: 'dragstart', ondragover: 'dragover', ondrop: 'drop', oninput: 'input', onmouseenter: 'mouseenter', onmouseleave: 'mouseleave', onkeydown: 'keydown', onfocus: 'focus', onblur: 'blur' };
  function render(node, scope, out) {
    if (node.nodeType === 3) { var t = node.nodeValue; out.push(document.createTextNode(t.indexOf('{{') >= 0 ? interp(t, scope) : t)); return; }
    if (node.nodeType !== 1) return;
    var tag = node.localName;
    if (tag === 'sc-if') { if (get(scope, (node.getAttribute('value') || '').replace(/[{}]/g, ''))) kids(node, scope, out); return; }
    if (tag === 'sc-for') {
      var list = get(scope, (node.getAttribute('list') || '').replace(/[{}]/g, '')) || [], as = node.getAttribute('as') || 'item';
      for (var i = 0; i < list.length; i++) { var s = Object.create(scope); s[as] = list[i]; s.$index = i; kids(node, s, out); }
      return;
    }
    var el = node.namespaceURI && node.namespaceURI !== 'http://www.w3.org/1999/xhtml' ? document.createElementNS(node.namespaceURI, node.nodeName) : document.createElement(tag);
    for (var a = 0; a < node.attributes.length; a++) {
      var at = node.attributes[a], name = at.name, val = at.value, low = name.toLowerCase();
      if (low.indexOf('hint-') === 0) continue;
      if (low.indexOf('on') === 0 && val.indexOf('{{') >= 0) {
        var fn = interp(val, scope); if (typeof fn !== 'function') continue;
        var ev = EVT[low]; if (ev === undefined) ev = low.slice(2);
        if (ev === null) ev = (tag === 'select' || (tag === 'input' && /checkbox|radio/.test(node.getAttribute('type') || ''))) ? 'change' : 'input';
        (function (f, e) { el.addEventListener(e, function (event) { if (e === 'submit') event.preventDefault(); f(event); }); })(fn, ev);
        continue;
      }
      var v = val.indexOf('{{') >= 0 ? interp(val, scope) : val;
      if (v === false || v == null) continue;
      if ((tag === 'input' || tag === 'textarea') && name === 'value') { el.value = String(v); if (tag === 'input') el.setAttribute('value', String(v)); continue; }
      try { el.setAttribute(name, v === true ? '' : String(v)); } catch (e) {}
    }
    kids(tag === 'template' ? node.content : node, scope, el.childNodes ? { push: function (n) { el.appendChild(n); } } : out);
    out.push(el);
  }
  function kids(node, scope, out) { var c = node.childNodes; for (var i = 0; i < c.length; i++) render(c[i], scope, out); }
  function pathOf(el, root) { var p = []; while (el && el !== root) { p.unshift(Array.prototype.indexOf.call(el.parentNode.childNodes, el)); el = el.parentNode; } return el === root ? p : null; }
  function atPath(root, p) { var n = root; for (var i = 0; i < p.length && n; i++) n = n.childNodes[p[i]]; return n; }

  window.DCLogic = function DCLogic() { this.state = null; this.props = {}; };
  window.DCLogic.prototype.setState = function (patch) {
    var p = typeof patch === 'function' ? patch(this.state || {}) : patch;
    this.state = Object.assign({}, this.state || {}, p);
    if (this.__schedule) this.__schedule();
  };
  window.FunnyDC = {
    mount: function (Comp) {
      var tpl = document.getElementById('dc-tpl'), root = document.getElementById('dc-root');
      var inst = new Comp(), queued = false;
      function draw() {
        queued = false;
        var a = document.activeElement, fp = null, s0 = 0, s1 = 0;
        if (a && root.contains(a) && /INPUT|TEXTAREA/.test(a.tagName)) { fp = pathOf(a, root); try { s0 = a.selectionStart; s1 = a.selectionEnd; } catch (e) {} }
        var vals = inst.renderVals ? inst.renderVals() : {};
        var out = []; kids(tpl.content, vals, out);
        root.replaceChildren.apply(root, out);
        if (fp) { var n = atPath(root, fp); if (n && n.focus) { n.focus(); try { n.setSelectionRange(s0, s1); } catch (e) {} } }
        if (window.FunnyNav) window.FunnyNav(root);
      }
      inst.__schedule = function () { if (!queued) { queued = true; requestAnimationFrame(draw); } };
      draw();
      if (inst.componentDidMount) inst.componentDidMount();
      return inst;
    }
  };
})();
