'use strict';
/* =====================================================================
   Configuración
   ===================================================================== */
var CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTMFNgk0XsVANDuhNOEj-K9ZDaT6ItcJo-ra3v5wPV5VEwoLeNoFdBYm70oymKTArSY6S3MlUzlt6st/pub?gid=263522090&single=true&output=csv';
var REFRESCO_MS = 60000;

// Nombre visible de cada cartera (columna "Abogado" de la planilla).
var CARTERAS = { 'A1135': '1ra vuelta', 'A1142': '2da vuelta' };

// Días del mes con más pagos. Se destacan en el gráfico y tienen su propia comparación.
var FECHAS_CLAVE=[5,10,15,20];

// La planilla tiene cobros completos desde esta fecha: no se compara contra nada anterior.
var DATOS_DESDE='2026-01-01';

// Padrones medibles: los últimos N de cada cartera.
var MEDIBLES_N=3;

// Feriados (AAAA-MM-DD). Solo se usan para aclarar por qué un día no tuvo cobros.
var FERIADOS={};
['2025-12-08','2025-12-25',
 '2026-01-01','2026-02-16','2026-02-17','2026-03-24','2026-04-02','2026-04-03','2026-05-01','2026-05-25',
 '2026-06-15','2026-07-09','2026-07-10','2026-08-17','2026-10-12','2026-11-23','2026-12-07','2026-12-08','2026-12-25',
 '2027-01-01'].forEach(function(f){ FERIADOS[f]=1; });

// Errores de tipeo evidentes en la columna Gestor -> nombre correcto.
// Mayúsculas y acentos ya se unifican solos; acá van solo los typos.
var ALIAS_GESTOR = {
  'plilar':'pilar','pilaer':'pilar','pilat':'pilar','pliar':'pilar',
  'tuit':'tuti','tuiti':'tuti','tut':'tuti','tui':'tuti','ttui':'tuti','atuti':'tuti','ttuti':'tuti',
  'morii':'mori','miili':'mili','luiciano':'luciano','juil':'juli','roco':'rocio',
  'mamon jr':'ramon jr','keil':'kei','coti':'coty'
};

/* =====================================================================
   Utilidades
   ===================================================================== */
function $(id){ return document.getElementById(id); }
function p2(n){ return String(n).padStart(2,'0'); }
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
function iso(d){ return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate()); }
function dt(s){ var p=s.split('-'); return new Date(+p[0],+p[1]-1,+p[2],12); }
function hoy(){ return iso(new Date()); }
function addDias(s,n){ var d=dt(s); d.setDate(d.getDate()+n); return iso(d); }
function diffDias(a,b){ return Math.round((dt(b)-dt(a))/86400000); }
function finMes(y,m){ return new Date(y,m+1,0,12); }
var nf0=new Intl.NumberFormat('es-AR',{maximumFractionDigits:0});
var nf1=new Intl.NumberFormat('es-AR',{minimumFractionDigits:1,maximumFractionDigits:1});
function pesos(n){ return '$'+nf0.format(Math.round(n||0)); }
function pesosC(n){
  n=n||0; var a=Math.abs(n);
  if(a>=1e9) return '$'+nf0.format(n/1e6)+'\u00a0M';
  if(a>=1e6) return '$'+nf1.format(n/1e6).replace(/,0$/,'')+'\u00a0M';
  if(a>=1e3) return '$'+nf0.format(n/1e3)+' mil';
  return '$'+nf0.format(n);
}
function pct(a,b){ return b?Math.round(a/b*100):0; }
function fmtFecha(s,o){ return s?dt(s).toLocaleDateString('es-AR',o).replace(/^([a-záéíóú]+\.?),/,'$1'):''; }
function fCorta(s){ if(!s) return ''; var p=s.split('-'); return p[2]+'/'+p[1]+'/'+p[0]; }
function sinAcento(s){ return s.normalize('NFD').replace(/[̀-ͯ]/g,''); }

function parsearFecha(str){
  if(!str) return '';
  var m=str.trim().replace(/\/{2,}/g,'/').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if(m){
    var d=+m[1],mo=+m[2],y=+m[3];
    if(mo<1||mo>12||d<1||d>31||y<2015||y>2040) return '';
    return y+'-'+p2(mo)+'-'+p2(d);
  }
  m=str.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m?str.trim():'';
}

// Acepta 247000 · 749502,16 · 297261.26 · 284.558,90 · $178.809,00
function parsearMonto(raw){
  var s=String(raw||'').replace(/[^0-9.,\-]/g,'');
  if(!s) return 0;
  var c=s.lastIndexOf(','), p=s.lastIndexOf('.');
  if(c>=0&&p>=0){ s = c>p ? s.replace(/\./g,'').replace(',','.') : s.replace(/,/g,''); }
  else if(c>=0){ s=s.replace(',','.'); }
  else if(p>=0){ if(/^-?\d{1,3}(\.\d{3})+$/.test(s)) s=s.replace(/\./g,''); }
  var n=parseFloat(s);
  return isFinite(n)?n:0;
}

function parseCSV(text,maxCols){
  var rows=[],row=[],cur='',q=false,i=0,n=text.length,c;
  for(;i<n;i++){
    c=text.charCodeAt(i);
    if(q){
      if(c===34){ if(text.charCodeAt(i+1)===34){ cur+='"'; i++; } else q=false; }
      else cur+=text[i];
    } else if(c===34){ q=true; }
    else if(c===44){ if(row.length<maxCols) row.push(cur); cur=''; }
    else if(c===10||c===13){
      if(c===13&&text.charCodeAt(i+1)===10) i++;
      if(row.length<maxCols) row.push(cur); cur='';
      rows.push(row); row=[];
    } else cur+=text[i];
  }
  if(cur!==''||row.length){ if(row.length<maxCols) row.push(cur); rows.push(row); }
  return rows;
}

/* =====================================================================
   Datos
   ===================================================================== */
var datos=[], calidad=null, gestorNombre={}, cargadoAlguna=false, ultimaLectura=null;

function claveGestor(raw){
  var k=sinAcento(String(raw||'').trim().toLowerCase()).replace(/\s+/g,' ');
  return ALIAS_GESTOR[k]||k;
}
function titulo(s){ return s.replace(/(^|\s)(\S)/g,function(m,a,b){ return a+b.toUpperCase(); }); }

function procesar(text){
  var rows=parseCSV(text,16);
  if(rows.length<2) throw new Error('La planilla llegó vacía');
  var H={};
  rows[0].forEach(function(h,i){
    var k=sinAcento(String(h).toLowerCase()).replace(/[^a-z0-9]/g,'');
    if(k&&H[k]===undefined) H[k]=i;
  });
  var col={ dni:H.dni, emp:H.empresa, fp:H.fechapago, tipo:H.tipopago, monto:H.monto, transf:H.transfodep, nro:H.nrooperacion, dniO:H.dniorigen, cta:H.ctadestino, ab:H.abogado, gs:H.gestor, pad:H.padron, rie:H.riesgo, ad:undefined };
  Object.keys(H).forEach(function(k){ if(k.indexOf('secarg')===0) col.ad=H[k]; });
  if(col.monto===undefined||col.fp===undefined) throw new Error('No encuentro las columnas MONTO y FECHAPAGO en la planilla');

  var out=[], variantes={}, cnt={};
  var Q={fecha:[],chico:[],sinGestor:[],sinRiesgo:0,sinPadron:0,sinCartera:[],marcado:[]};
  function g(r,i){ return i===undefined?'':String(r[i]||'').trim(); }
  for(var i=1;i<rows.length;i++){
    var r=rows[i]; if(!r||r.length<5) continue;
    var monto=parsearMonto(g(r,col.monto));
    if(!(monto>0)) continue;
    var fpRaw=g(r,col.fp), fp=parsearFecha(fpRaw);
    var adRaw=g(r,col.ad), ad=parsearFecha(adRaw);
    var pend=adRaw==='';
    var gsRaw=g(r,col.gs), gk=claveGestor(gsRaw);
    var esDni=/^\d{6,}$/.test(gk);
    if(!gk||esDni) gk='';
    else { (variantes[gk]=variantes[gk]||{})[gsRaw]=((variantes[gk]||{})[gsRaw]||0)+1; cnt[gk]=(cnt[gk]||0)+1; }
    var padRaw=g(r,col.pad), padIso=parsearFecha(padRaw);
    var rie=g(r,col.rie).toUpperCase(); if(rie!=='ALTO'&&rie!=='MEDIO'&&rie!=='BAJO') rie='ND';
    var ab=g(r,col.ab).toUpperCase();
    var o={ fila:i+1, dni:g(r,col.dni), emp:g(r,col.emp), fpRaw:fpRaw, fp:fp, tipo:g(r,col.tipo), monto:monto,
      transf:g(r,col.transf), nro:g(r,col.nro), dniO:g(r,col.dniO), cta:g(r,col.cta),
      ab:ab, abRaw:g(r,col.ab), gk:gk, gsRaw:gsRaw, pad:padIso||(padRaw?('x:'+padRaw):''), padRaw:padRaw, rie:rie,
      ad:ad, adRaw:adRaw, pend:pend };
    out.push(o);
    if(!fp) Q.fecha.push(o);
    if(monto<1000) Q.chico.push(o);
    if(!gk) Q.sinGestor.push(o);
    if(!ab) Q.sinCartera.push(o);
    if(!pend&&!ad) Q.marcado.push(o);
    if(rie==='ND') Q.sinRiesgo++;
    if(!padRaw) Q.sinPadron++;
  }
  if(!out.length) throw new Error('La planilla no tiene pagos con monto');
  gestorNombre={};
  Object.keys(variantes).forEach(function(k){
    var best='',bn=-1; Object.keys(variantes[k]).forEach(function(v){ if(variantes[k][v]>bn){ bn=variantes[k][v]; best=v; } });
    gestorNombre[k]=(best===best.toUpperCase()&&best.length<=3)?best:titulo(best.toLowerCase());
  });
  Q.raros=out.filter(function(o){ return o.gk&&cnt[o.gk]<=3; });
  datos=out; calidad=Q; armarPadrones();
}
function nomGestor(k){ return k?(gestorNombre[k]||k):'Sin gestor'; }
function nomCartera(k){ return k?(CARTERAS[k]?k+' · '+CARTERAS[k]:k):'Sin cartera'; }
function nomPadron(k){ if(!k) return 'Sin padrón'; return k.indexOf('x:')===0?k.slice(2):fCorta(k); }
var NOM_RIESGO={ALTO:'Alto',MEDIO:'Medio',BAJO:'Bajo',ND:'Sin dato'};

function cargar(manual){
  $('btnRef').classList.add('loading');
  setLive('ld', cargadoAlguna?'Actualizando':'Conectando con la planilla');
  fetch(CSV_URL+'&_='+Date.now(),{cache:'no-store'})
    .then(function(res){ if(!res.ok) throw new Error('la planilla respondió '+res.status); return res.text(); })
    .then(function(text){
      procesar(text);
      cargadoAlguna=true; ultimaLectura=new Date();
      $('errBox').classList.remove('show');
      setLive('ok','Datos al día, '+ultimaLectura.toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit'}));
      render();
    })
    .catch(function(e){
      setLive('err','Sin conexión con la planilla');
      var b=$('errBox');
      b.textContent=(cargadoAlguna
        ? 'No pude actualizar: '+e.message+'. Estás viendo los datos de las '+ultimaLectura.toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit'})+'; vuelvo a intentar en un minuto.'
        : 'No pude leer la planilla: '+e.message+'. Revisá la conexión y tocá Actualizar.');
      b.classList.add('show');
      if(!cargadoAlguna){ $('vTotal').textContent='—'; }
    })
    .then(function(){ $('btnRef').classList.remove('loading'); });
}
function setLive(c,t){ $('live').className='live '+c; $('liveTxt').textContent=t; }

/* =====================================================================
   Estado (se guarda en la URL para poder compartir la vista)
   ===================================================================== */
var S={ p:'hoy', desde:'', hasta:'', m:'imp', c:'', r:'', pad:'', g:'', med:'' };
var UI={ gSort:'t', gDir:-1, gTodo:false, pTodo:false, pOrd:'fecha', vista:'dia', medC:'', medTodo:false, dSort:'f', dDir:-1, dLim:50 };

function rangoDe(p){
  var t=hoy(), d=dt(t);
  if(p==='hoy') return [t,t];
  if(p==='ayer'){ var a=addDias(t,-1); return [a,a]; }
  if(p==='semana'){ var w=d.getDay()||7; return [addDias(t,-(w-1)),t]; }
  if(p==='mes') return [iso(new Date(d.getFullYear(),d.getMonth(),1,12)),t];
  if(p==='mesant') return [iso(new Date(d.getFullYear(),d.getMonth()-1,1,12)),iso(finMes(d.getFullYear(),d.getMonth()-1))];
  if(p==='anio') return [d.getFullYear()+'-01-01',t];
  return null;
}
function rango(){
  var r=rangoDe(S.p);
  if(r) return r;
  var a=S.desde||hoy(), b=S.hasta||a;
  return a<=b?[a,b]:[b,a];
}
function leerHash(){
  var q=new URLSearchParams(location.hash.slice(1));
  if(q.get('p')) S.p=q.get('p');
  if(q.get('d')&&q.get('h')){ S.p='x'; S.desde=q.get('d'); S.hasta=q.get('h'); }
  if(q.get('m')==='transf') S.m='transf';
  S.c=q.get('c')||''; S.r=q.get('r')||''; S.pad=q.get('pad')||''; S.g=q.get('g')||''; S.med=q.get('med')?'1':'';
  if(!rangoDe(S.p)&&!(S.desde&&S.hasta)) S.p='hoy';
}
function escribirHash(){
  var q=new URLSearchParams();
  if(rangoDe(S.p)){ if(S.p!=='hoy') q.set('p',S.p); } else { q.set('d',S.desde); q.set('h',S.hasta); }
  if(S.m!=='imp') q.set('m',S.m);
  if(S.c) q.set('c',S.c); if(S.r) q.set('r',S.r); if(S.pad) q.set('pad',S.pad); if(S.g) q.set('g',S.g); if(S.med) q.set('med','1');
  var h=q.toString();
  history.replaceState(null,'',h?'#'+h:location.pathname+location.search);
}
function set(parche){
  Object.keys(parche).forEach(function(k){ S[k]=parche[k]; });
  UI.dLim=50;
  escribirHash(); render();
}
function toggle(dim,val){ var o={}; o[dim]=S[dim]===val?'':val; set(o); }

/* =====================================================================
   Filtros
   ===================================================================== */
// Día al que se atribuye un pago según el modo elegido.
function fechaRef(r,t){
  if(S.m==='imp') return r.pend?t:r.ad;
  return r.fp||(r.pend?t:'');
}
function enPeriodo(r,a,b,t){ var f=fechaRef(r,t); return f!==''&&f>=a&&f<=b; }
function pasa(r,menos){
  if(menos!=='c'&&S.c&&(r.ab||'-')!==S.c) return false;
  if(menos!=='r'&&S.r&&r.rie!==S.r) return false;
  if(menos!=='pad'&&S.pad&&(r.pad||'-')!==S.pad) return false;
  if(menos!=='g'&&S.g&&(r.gk||'-')!==S.g) return false;
  return true;
}
/* ---------- Padrones medibles ---------- */
var PADRONES={};   // cartera -> fechas de padrón válidas, de la más nueva a la más vieja
// Una fecha vale como padrón de una cartera si no es una carga suelta: tiene que ser de esa cartera
// (20% o más de los pagos con esa fecha) y pesar frente al padrón principal de ese mes (5% o más).
function armarPadrones(){
  var n={}, porFecha={}, mesMax={};
  datos.forEach(function(r){
    if(!r.ab||!/^\d{4}-/.test(r.pad)) return;
    (n[r.ab]=n[r.ab]||{})[r.pad]=(n[r.ab][r.pad]||0)+1; porFecha[r.pad]=(porFecha[r.pad]||0)+1;
  });
  PADRONES={};
  Object.keys(n).sort().forEach(function(c){
    var fs=Object.keys(n[c]).filter(function(f){ return n[c][f]>=porFecha[f]*.2; });
    mesMax={}; fs.forEach(function(f){ var m=f.slice(0,7); mesMax[m]=Math.max(mesMax[m]||0,n[c][f]); });
    fs=fs.filter(function(f){ return n[c][f]>=mesMax[f.slice(0,7)]*.05; }).sort().reverse();
    if(fs.length) PADRONES[c]=fs;
  });
}
// Los medibles a una fecha: así noviembre se compara con los que eran medibles en noviembre.
function mediblesDe(c,ref){ return (PADRONES[c]||[]).filter(function(f){ return f<=ref; }).slice(0,MEDIBLES_N); }
function conjuntoMedible(ref){
  var m={}; Object.keys(PADRONES).forEach(function(c){ mediblesDe(c,ref).forEach(function(f){ m[c+'|'+f]=1; }); });
  return m;
}
function filas(a,b,menos){
  var t=hoy(),out=[],M=S.med?conjuntoMedible(b):null;
  for(var i=0;i<datos.length;i++){ var r=datos[i]; if(enPeriodo(r,a,b,t)&&pasa(r,menos)&&(!M||M[r.ab+'|'+r.pad])) out.push(r); }
  return out;
}
function agrupar(rs,fk){
  var m={},k,o;
  for(var i=0;i<rs.length;i++){
    var r=rs[i]; k=fk(r);
    o=m[k]||(m[k]={k:k,t:0,n:0,conf:0,pendT:0,pendN:0,ALTO:0,MEDIO:0,BAJO:0,ND:0});
    o.t+=r.monto; o.n++;
    if(r.pend){ o.pendT+=r.monto; o.pendN++; } else o.conf+=r.monto;
    o[r.rie]+=r.monto;
  }
  return Object.keys(m).map(function(x){ return m[x]; });
}
function suma(rs){ var s=0; for(var i=0;i<rs.length;i++) s+=rs[i].monto; return s; }


/* =====================================================================
   Comparación: siempre la misma fecha del mes anterior (el 20 contra el 20)
   ===================================================================== */
// Corre una fecha k meses. Si ese día no existe (31 en un mes de 30) toma el último del mes.
function masMeses(s,k){
  var d=dt(s), y=d.getFullYear(), m=d.getMonth()+k;
  return iso(new Date(y,m,Math.min(d.getDate(),finMes(y,m).getDate()),12));
}
function esFinMes(s){ var d=dt(s); return d.getDate()===finMes(d.getFullYear(),d.getMonth()).getDate(); }
function periodoAnterior(a,b){
  var k=1; while(masMeses(b,-k)>=a) k++;      // períodos de varios meses retroceden esa misma cantidad
  var pa=masMeses(a,-k), pb=masMeses(b,-k);
  if(a!==b&&dt(a).getDate()===1&&esFinMes(b)){ var x=dt(pb); pb=iso(finMes(x.getFullYear(),x.getMonth())); }
  var otro=dt(pa).getFullYear()!==dt(a).getFullYear();
  var txt=a===b?'el '+fmtFecha(pa,{weekday:'long',day:'numeric',month:'long'}):etiquetaRango(pa,pb,!otro);
  return {a:pa,b:pb,k:k,txt:txt,corto:a===b?fmtFecha(pa,{day:'numeric',month:'short'}):(k===1&&dt(pa).getMonth()===dt(pb).getMonth()?fmtFecha(pa,{month:'long'}):'período ant.'),
    sinDatos:pa<DATOS_DESDE, ajuste:a===b&&dt(pa).getDate()!==dt(a).getDate()};
}
// Totales por día con los filtros aplicados: lo usan el resumen, el gráfico y las fechas fuertes.
// Con "Medibles" activo hay un índice por cada juego de padrones (ref = fecha a la que se miran).
var INDICES={};
function indice(ref){
  var M=S.med?conjuntoMedible(ref):null, k=M?Object.keys(M).join():'';
  if(INDICES[k]) return INDICES[k];
  var D=INDICES[k]={}, t=hoy();
  for(var i=0;i<datos.length;i++){
    var r=datos[i]; if(!pasa(r,null)||(M&&!M[r.ab+'|'+r.pad])) continue;
    var f=fechaRef(r,t); if(!f) continue;
    var o=D[f]||(D[f]={c:0,p:0,n:0});
    if(r.pend) o.p+=r.monto; else o.c+=r.monto;
    o.n++;
  }
  return D;
}
function tot(a,b,ref){
  var s={t:0,c:0,p:0,n:0}, D=indice(ref||b||a);
  Object.keys(D).forEach(function(f){ if(f>=a&&f<=(b||a)){ var o=D[f]; s.c+=o.c; s.p+=o.p; s.n+=o.n; } });
  s.t=s.c+s.p; return s;
}
function siguienteConCobros(f,t,ref){
  for(var i=1;i<=5;i++){ var x=addDias(f,i); if(x>t) return null; var v=tot(x,x,ref).t; if(v>0) return {f:x,t:v}; }
  return null;
}
function diaSem(f,largo){ return FERIADOS[f]?'feriado':fmtFecha(f,{weekday:largo?'long':'short'}).replace('.',''); }
function pctTxt(v,p){ var d=(v-p)/p*100, a=Math.abs(d); return (d>=0?'▲ ':'▼ ')+(a>=100?nf0:nf1).format(a)+'%'; }
function dlt(v,p,tag){ return p>0&&v>0?'<'+(tag||'span')+' class="dl num '+(v>=p?'up':'down')+'">'+pctTxt(v,p)+'</'+(tag||'span')+'>':''; }
function mayus(s){ return s.charAt(0).toUpperCase()+s.slice(1); }

function etiquetaRango(a,b,corta){
  var da=dt(a), db=dt(b);
  if(a===b) return fmtFecha(a,corta?{day:'numeric',month:'long'}:{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  if(da.getMonth()===db.getMonth()&&da.getFullYear()===db.getFullYear()){
    var mes=fmtFecha(a,corta?{month:'long'}:{month:'long',year:'numeric'});
    if(da.getDate()===1&&db.getDate()===finMes(db.getFullYear(),db.getMonth()).getDate()) return mes;
    return da.getDate()+' al '+db.getDate()+' de '+mes;
  }
  var o={day:'numeric',month:'short'};
  return fmtFecha(a,o)+' al '+fmtFecha(b,da.getFullYear()===db.getFullYear()&&corta?o:{day:'numeric',month:'short',year:'numeric'});
}

/* =====================================================================
   Render
   ===================================================================== */
var CMP=null;   // período de comparación vigente
function marcar(id,k,v){ if($(id)) [].forEach.call($(id).children,function(x){ x.setAttribute('aria-pressed',String(x.dataset[k]===v)); }); }
function render(){
  var R=rango(), a=R[0], b=R[1], t=hoy();
  marcar('segPeriodo','p',S.p); marcar('segModo','m',S.m); marcar('segPad','o',UI.pOrd); marcar('segVista','v',UI.vista); marcar('segMed','d',S.med);
  $('fDesde').value=a; $('fHasta').value=b;
  renderCtx(a,b);
  if(!cargadoAlguna) return;
  document.body.classList.remove('cargando');
  INDICES={};
  CMP=periodoAnterior(a,b); CMP.abierto=a===b&&a===t;
  var rs=filas(a,b,null);
  renderResumen(a,b,t,rs);
  renderChart(a,b,t);
  renderClaves(a,b,t);
  renderMedibles(a,b,t);
  renderMeses(b,t);
  renderGestores(a,b);
  renderCarteras(a,b);
  renderRiesgo(a,b);
  renderPadrones(a,b);
  renderPagos(rs);
  $('pie1').textContent=nf0.format(datos.length)+' pagos leídos de la planilla. Se actualiza solo cada minuto.';
  var nQ=calidad.fecha.length+calidad.sinGestor.length+calidad.sinCartera.length+calidad.marcado.length+calidad.raros.length;
  var bq=$('btnCalidad'); bq.hidden=!nQ; bq.textContent=nf0.format(nQ)+' filas para revisar en la planilla';
}

function renderCtx(a,b){
  var tit=etiquetaRango(a,b,false), chips=[];
  var h='<h1>'+esc((S.m==='imp'?'Imputado ':'Transferido ')+(a===b?(a===hoy()?'hoy, '+etiquetaRango(a,b,false):'el '+tit):'del '+tit).replace(/^del ([a-z]+ de \d{4})$/,'en $1'))+'</h1>';
  if(S.med) chips.push(['med','Padrones medibles']);
  if(S.c) chips.push(['c','Cartera '+nomCartera(S.c==='-'?'':S.c)]);
  if(S.r) chips.push(['r','Riesgo '+NOM_RIESGO[S.r].toLowerCase()]);
  if(S.pad) chips.push(['pad','Padrón '+nomPadron(S.pad==='-'?'':S.pad)]);
  if(S.g) chips.push(['g',nomGestor(S.g==='-'?'':S.g)]);
  chips.forEach(function(c){ h+='<span class="chip">'+esc(c[1])+'<button data-quitar="'+c[0]+'" aria-label="Quitar filtro '+esc(c[1])+'">×</button></span>'; });
  if(chips.length>1) h+='<button class="linkbtn" data-quitar="*">Quitar todos</button>';
  $('ctx').innerHTML=h;
}

/* ---------- Resumen ---------- */
function textoComparacion(a,b,t,v,pv){
  var P=CMP, nota=P.ajuste?' '+mayus(fmtFecha(P.a,{month:'long'}))+' no tiene día '+dt(a).getDate()+', se toma el último.':'';
  if(P.sinDatos) return 'Sin comparación: la planilla tiene cobros completos recién desde '+fmtFecha(DATOS_DESDE,{month:'long',year:'numeric'})+'.';
  var sg;
  if(a===b&&pv<=0){
    sg=siguienteConCobros(P.a,t,P.b);
    return mayus(P.txt)+' no tuvo cobros'+(S.m==='imp'?' imputados':'')+(sg?'. El siguiente con cobros fue el '+fmtFecha(sg.f,{weekday:'long',day:'numeric'})+', con '+pesosC(sg.t):'')+'.'+nota;
  }
  if(pv<=0) return 'No hubo cobros en '+esc(P.txt)+' para comparar.';
  if(a>t) return mayus(P.txt)+' se cobraron '+pesosC(pv)+'.'+nota;
  if(P.abierto&&v<pv) return '<div class="avance"><i style="width:'+(v/pv*100)+'%"></i></div>El día sigue abierto: va '+pct(v,pv)+'% de lo cobrado '+P.txt+' ('+pesosC(pv)+'). Faltan '+pesosC(pv-v)+' para igualarlo.'+nota;
  if(a===b&&v<=0){
    sg=siguienteConCobros(a,t,b);
    return 'Sin cobros este '+diaSem(a,true)+'. '+mayus(P.txt)+' se cobraron '+pesosC(pv)+(sg?'. Acá el siguiente día con cobros fue el '+fmtFecha(sg.f,{weekday:'long',day:'numeric'})+', con '+pesosC(sg.t):'')+'.'+nota;
  }
  return '<span class="pc '+(v>=pv?'up':'down')+'">'+pctTxt(v,pv)+' <small>'+pesosC(Math.abs(v-pv))+(v>=pv?' más':' menos')+'</small></span>contra '+(a===b?'':/^\d/.test(P.txt)?'lo cobrado del ':'')+esc(P.txt)+' ('+pesosC(pv)+').'+nota;
}
function renderResumen(a,b,t,rs){
  var T=tot(a,b), P=tot(CMP.a,CMP.b), h='', comp=!CMP.sinDatos&&!CMP.abierto;
  $('vTotal').textContent=pesos(T.t);
  $('vDelta').innerHTML=textoComparacion(a,b,t,T.t,P.t);
  $('splitBar').innerHTML=T.t?'<i class="c-cur" style="width:'+(T.c/T.t*100)+'%"></i>'+(T.p?'<i class="c-pen" style="width:'+(T.p/T.t*100)+'%"></i>':''):'';
  function fila(n,v,x){ h+='<div><dt>'+n+'</dt><dd class="num">'+v+(x||'')+'</dd></div>'; }
  var pn=0, gs={}; rs.forEach(function(r){ if(r.pend) pn++; if(r.gk) gs[r.gk]=1; });
  fila('<i class="sw c-cur"></i>Confirmado',pesos(T.c),'<small>'+nf0.format(T.n-pn)+' pagos</small>');
  fila('<i class="sw c-pen"></i>Pendiente',pesos(T.p),'<small>'+nf0.format(pn)+(pn===1?' pago':' pagos')+'</small>');
  fila('Pagos',nf0.format(T.n),comp?dlt(T.n,P.n,'small'):'');
  fila('Pago promedio',T.n?pesos(T.t/T.n):'—',comp&&P.n&&T.n?dlt(T.t/T.n,P.t/P.n,'small'):'');
  fila('Gestores con cobros',nf0.format(Object.keys(gs).length));
  var ini=b.slice(0,8)+'01', dia=dt(b).getDate(), pini=masMeses(ini,-1), pmes=fmtFecha(pini,{month:'long'});
  if(a===b&&dia>1&&b<=t){
    var m=tot(ini,b,b).t, pm=tot(pini,masMeses(b,-1)).t;
    fila('Mes, del 1 al '+dia,pesosC(m),pini<DATOS_DESDE?'':dlt(m,pm,'small'));
  } else if(a===ini&&b===t&&dia>5&&!esFinMes(b)&&pini>=DATOS_DESDE){
    // Lo cobrado hasta ayer, escalado por lo que el mes anterior sumó después de esa misma fecha.
    var ay=addDias(t,-1), pd=dt(pini), pf=iso(finMes(pd.getFullYear(),pd.getMonth())), rp=masMeses(b,-1), base=tot(pini,masMeses(ay,-1),rp).t;
    if(base>0){ fila('Cierre estimado',pesosC(tot(ini,ay,b).t*tot(pini,pf,rp).t/base)); h+='<p>Si el resto del mes rinde como '+pmes+'.</p>'; }
  }
  $('datosL').innerHTML=h;
}

/* ---------- Gráfico principal ---------- */
var chartBuckets=[], chartModo='';
function armarBuckets(a,b,t){
  var n=diffDias(a,b)+1, bs=[], i, x, d=dt(a), y=d.getFullYear(), m=d.getMonth();
  if(a.slice(0,7)===b.slice(0,7)){
    var ini=y+'-'+p2(m+1)+'-01', pi=masMeses(ini,-1), pd=dt(pi), hay=pi>=DATOS_DESDE;
    var f1=finMes(y,m).getDate(), f0=finMes(pd.getFullYear(),pd.getMonth()).getDate();
    for(i=1;i<=Math.max(f1,hay?f0:0);i++) bs.push({d:i,a:i<=f1?ini.slice(0,8)+p2(i):'',pa:hay&&i<=f0?pi.slice(0,8)+p2(i):'',lab:String(i),clave:FECHAS_CLAVE.indexOf(i)>=0});
    bs.forEach(function(q){ q.b=q.a; q.pb=q.pa; q.sel=q.a>=a&&q.a<=b; });
    return {bs:bs,modo:'mes',prev:hay,mes:ini,pmes:pi};
  }
  if(n<=45){
    for(i=0;i<n;i++){ x=addDias(a,i); var q=masMeses(x,-CMP.k), ok=!CMP.sinDatos; bs.push({a:x,b:x,pa:ok?q:'',pb:ok?q:'',lab:String(dt(x).getDate()),sel:true,clave:FECHAS_CLAVE.indexOf(dt(x).getDate())>=0}); }
    return {bs:bs,modo:'dia',prev:!CMP.sinDatos};
  }
  x=a;
  while(x<=b){
    var w=dt(x).getDay()||7, f=n<=190?addDias(x,7-w):iso(finMes(dt(x).getFullYear(),dt(x).getMonth())); if(f>b) f=b;
    bs.push({a:x,b:f,pa:'',pb:'',sel:true,lab:fmtFecha(x,n<=190?{day:'numeric',month:'short'}:{month:'short'})}); x=addDias(f,1);
  }
  return {bs:bs,modo:n<=190?'semana':'meses',prev:false};
}
function niceMax(v){
  if(v<=0) return 1;
  var e=Math.pow(10,Math.floor(Math.log10(v))), m=v/e;
  return (m<=1?1:m<=1.2?1.2:m<=1.6?1.6:m<=2?2:m<=2.4?2.4:m<=3?3:m<=4?4:m<=5?5:m<=6?6:m<=8?8:10)*e;
}
function renderChart(a,b,t){
  var B=armarBuckets(a,b,t), refP=B.modo==='mes'?masMeses(b,-1):CMP.b, bs=B.bs, el=$('chart'), i, ac=0, ap=0;
  var acum=UI.vista==='acum'&&B.modo==='mes';
  chartModo=B.modo;
  bs.forEach(function(x){
    var v=x.a?tot(x.a,x.b,b):{c:0,p:0,n:0,t:0}, p=x.pa?tot(x.pa,x.pb,refP):{t:0,n:0};
    x.c=v.c; x.p=v.p; x.n=v.n; x.t=v.t; x.pt=p.t; x.pn=p.n; x.fut=!x.a||x.a>t;
    ac+=x.t; ap+=x.pt; x.ac=ac; x.ap=ap;
  });
  chartBuckets=bs;
  var nomA=B.mes?fmtFecha(B.mes,{month:'long'}):'', nomP=B.pmes?fmtFecha(B.pmes,{month:'long'}):'';
  $('chartT').textContent=B.modo==='mes'?(B.prev?mayus(nomA)+' contra '+nomP+', fecha por fecha':mayus(nomA)+', día por día'):B.modo==='dia'?'Cobrado por día':B.modo==='semana'?'Cobrado por semana':'Cobrado por mes';
  $('segVista').hidden=B.modo!=='mes'; $('segVista').style.display=B.modo==='mes'?'':'none';
  $('chartL').innerHTML='<span class="leg"><i class="sw c-cur"></i>'+(nomA?mayus(nomA):'Confirmado')+'</span>'
    +(bs.some(function(x){ return x.p>0; })&&!acum?' &nbsp; <span class="leg"><i class="sw c-pen"></i>Pendiente</span>':'')
    +(B.prev?' &nbsp; <span class="leg"><i class="sw c-prev"></i>'+(nomP?mayus(nomP):'Misma fecha, mes anterior')+'</span>':'');

  var W=Math.max(280,el.clientWidth), H=Math.max(250,el.clientHeight), ml=56, mr=acum?66:4, mt=16, mb=26;
  var iw=W-ml-mr, ih=H-mt-mb, y0=mt+ih, max=0;
  bs.forEach(function(x){ max=Math.max(max,acum?x.ac:x.t,acum?x.ap:x.pt); });
  var top=niceMax(max), band=iw/bs.length, bw=Math.max(3,Math.min(14,band*.5)), gw=Math.max(bw+2,Math.min(24,band*.84));
  function Y(v){ return y0-v/top*ih; }
  function X(j){ return ml+band*j+band/2; }
  var s='<svg viewBox="0 0 '+W+' '+H+'" aria-hidden="true"><defs><pattern id="hx" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="var(--hx2)"/><rect width="2" height="5" fill="var(--hx1)"/></pattern></defs>';
  bs.forEach(function(x,j){ if(x.clave) s+='<rect x="'+(ml+band*j)+'" y="'+mt+'" width="'+band+'" height="'+(ih+mb)+'" fill="var(--d2)"/>'; });
  for(i=0;i<=4;i++) s+='<line x1="'+ml+'" x2="'+(W-mr)+'" y1="'+Y(top*i/4)+'" y2="'+Y(top*i/4)+'" stroke="var(--'+(i?'dl':'dl2')+')"/><text x="'+(ml-9)+'" y="'+(Y(top*i/4)+4)+'" text-anchor="end">'+(i?esc(pesosC(top*i/4)):'0')+'</text>';

  if(acum){
    var pc=[], pp=[], uc=-1, up=-1;
    bs.forEach(function(x,j){ if(!x.fut){ pc.push(X(j)+' '+Y(x.ac)); uc=j; } if(x.pa){ pp.push(X(j)+' '+Y(x.ap)); up=j; } });
    if(pp.length) s+='<path d="M'+pp.join('L')+'" fill="none" stroke="var(--prev)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
    if(pc.length) s+='<path d="M'+X(0)+' '+y0+'L'+pc.join('L')+'L'+X(uc)+' '+y0+'Z" fill="var(--cur)" opacity=".12"/><path d="M'+pc.join('L')+'" fill="none" stroke="var(--cur)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>';
    if(up>=0){
      var yp=Y(bs[up].ap);
      if(uc>=up&&Math.abs(Y(bs[uc].ac)-yp)<17) yp+=Y(bs[uc].ac)<=yp?17:-17;
      s+='<text class="lp" x="'+(X(up)+8)+'" y="'+(yp+4)+'">'+esc(pesosC(bs[up].ap))+'</text>';
    }
    if(uc>=0){
      s+='<circle cx="'+X(uc)+'" cy="'+Y(bs[uc].ac)+'" r="5" fill="var(--cur)" stroke="var(--d)" stroke-width="2"/>';
      s+=uc>bs.length-4?'<text class="lv" x="'+(X(uc)+8)+'" y="'+(Y(bs[uc].ac)+4)+'">'+esc(pesosC(bs[uc].ac))+'</text>'
        :'<text class="lv" x="'+(X(uc)-8)+'" y="'+(Y(bs[uc].ac)-10)+'" text-anchor="'+(uc>4?'end':'start')+'">'+esc(pesosC(bs[uc].ac))+'</text>';
    }
  } else bs.forEach(function(x,j){
    var cx=X(j), op=x.sel||B.modo!=='mes'?1:.55;
    if(x.pt>0) s+='<g opacity="'+op+'"><rect x="'+(cx-gw/2)+'" y="'+Y(x.pt)+'" width="'+gw+'" height="'+(y0-Y(x.pt))+'" fill="var(--prev-f)"/><rect x="'+(cx-gw/2)+'" y="'+(Y(x.pt)-1)+'" width="'+gw+'" height="2" fill="var(--prev)"/></g>';
    function barra(v0,v1,fill){
      var h=(v1-v0)/top*ih; if(h<=0) return;
      var gap=v0>0?2:0, yb=Y(v0)-gap, hh=Math.max(2,h-gap), r=Math.min(4,bw/2,hh);
      if(fill==='c'&&x.p>0) r=0;
      s+='<path opacity="'+op+'" d="M'+(cx-bw/2)+' '+yb+'v'+(-(hh-r))+'q0 '+(-r)+' '+r+' '+(-r)+'h'+(bw-2*r)+'q'+r+' 0 '+r+' '+r+'v'+(hh-r)+'Z" fill="'+(fill==='c'?'var(--cur)':'url(#hx)')+'"/>';
    }
    barra(0,x.c,'c'); barra(x.c,x.t,'p');
  });
  var cada=Math.ceil(bs.length/(W<520?6:B.modo==='semana'?10:31));
  bs.forEach(function(x,j){
    var uno=x.sel&&a===b, ver=B.modo==='mes'&&cada>1?(x.clave||x.d===1||((x.d===25||x.d===30)&&!(a===b&&Math.abs(dt(b).getDate()-x.d)===1))||uno):j%cada===0;
    if(ver) s+='<text x="'+X(j)+'" y="'+(H-8)+'" text-anchor="middle"'+(x.clave||uno?' class="on"':'')+'>'+esc(x.lab)+'</text>';
    if(uno) s+='<rect x="'+(X(j)-gw/2)+'" y="'+(H-3)+'" width="'+gw+'" height="3" fill="var(--cur)"/>';
    s+='<rect class="hit" data-b="'+j+'" x="'+(ml+band*j)+'" y="'+mt+'" width="'+band+'" height="'+(ih+mb)+'" fill="transparent"/>';
  });
  el.innerHTML=s+'</svg>';
  el.setAttribute('aria-label',$('chartT').textContent+'. Los valores están en el botón Ver tabla.');
}
function tipBucket(j){
  var x=chartBuckets[j]; if(!x) return '';
  var ac=UI.vista==='acum'&&chartModo==='mes', v=ac?x.ac:x.t, p=ac?x.ap:x.pt, o={weekday:'short',day:'numeric',month:'short'};
  function n(f,g){ return f===g?fmtFecha(f,o):etiquetaRango(f,g,true); }
  var h='<b>'+(ac?'Acumulado al día '+x.d:esc(x.a?mayus(n(x.a,x.b)):'Día '+x.d))+'</b><table>';
  if(x.a&&!x.fut) h+='<tr><td>'+esc(ac?n(x.a,x.b):'Cobrado')+'</td><td class="num"><b>'+pesos(v)+'</b></td></tr>';
  if(x.pa) h+='<tr><td>'+esc(n(x.pa,x.pb))+'</td><td class="num">'+pesos(p)+'</td></tr>';
  if(!x.fut&&v>0&&p>0) h+='<tr><td>Diferencia</td><td class="num">'+pctTxt(v,p)+'</td></tr>';
  if(!ac&&x.p) h+='<tr><td>Pendiente</td><td class="num">'+pesos(x.p)+'</td></tr>';
  if(!ac&&!x.fut) h+='<tr><td>Pagos</td><td class="num">'+nf0.format(x.n)+'</td></tr>';
  return h+'</table>';
}
function abrirTabla(){
  var mes=chartModo==='mes', cmp=chartBuckets.some(function(x){ return x.pa; });
  var h='<div class="tblwrap"><table><thead><tr><th class="l">Fecha</th><th>Cobrado</th>'+(cmp?'<th class="l">Se compara con</th><th>Cobrado</th><th>Diferencia</th>':'')+(mes?'<th>Acumulado</th>'+(cmp?'<th>Acum. anterior</th>':''):'')+'</tr></thead><tbody>';
  chartBuckets.forEach(function(x){
    function n(f,g){ return !f?'—':f===g?fmtFecha(f,{weekday:'short',day:'numeric',month:'short'}):etiquetaRango(f,g,true); }
    h+='<tr'+(x.clave?' class="kd"':'')+'><td class="l">'+esc(n(x.a,x.b))+'</td><td class="num">'+(x.fut?'—':pesos(x.t))+'</td>'
      +(cmp?'<td class="l">'+esc(n(x.pa,x.pb))+'</td><td class="num">'+(x.pa?pesos(x.pt):'—')+'</td><td>'+((!x.fut&&dlt(x.t,x.pt))||'—')+'</td>':'')
      +(mes?'<td class="num">'+(x.fut?'—':pesos(x.ac))+'</td>'+(cmp?'<td class="num">'+(x.pa?pesos(x.ap):'—')+'</td>':''):'')+'</tr>';
  });
  $('dlgT').textContent=$('chartT').textContent; $('dlgB').innerHTML=h+'</tbody></table></div>'; $('dlg').showModal();
}

/* ---------- Fechas fuertes ---------- */
function renderClaves(a,b,t){
  var pre=b.slice(0,8), pi=masMeses(pre+'01',-1), hay=pi>=DATOS_DESDE, pm=fmtFecha(pi,{month:'long'}), pc=fmtFecha(pi,{month:'short'}).replace('.','');
  var rp=masMeses(b,-1), h='<div class="cl-t"><h2>Fechas fuertes</h2><p>'+mayus(fmtFecha(b,{month:'long'}))+(hay?' contra '+pm+', el mismo día.':'.')+'</p></div>';
  FECHAS_CLAVE.forEach(function(d){
    var f=pre+p2(d), pf=masMeses(f,-1), v=tot(f,f,b).t, pv=hay?tot(pf,pf,rp).t:0, fut=f>t, sg, x='';
    var ref=diaSem(pf)+' '+d+' '+pc;
    if(hay){
      if(pv>0) x+='<p>'+esc(ref)+': '+pesosC(pv)+'</p>';
      else { sg=siguienteConCobros(pf,t,rp); x+='<p>'+esc(ref)+': sin cobros'+(sg?'. '+mayus(esc(diaSem(sg.f)))+' '+dt(sg.f).getDate()+': '+pesosC(sg.t):'')+'</p>'; }
    }
    var val;
    if(fut) val='Todavía no llegó';
    else if(v>0) val=pesosC(v)+(f===t&&v<pv?' <small>va '+pct(v,pv)+'%</small>':dlt(v,pv,'small'));
    else { val='Sin cobros'; sg=siguienteConCobros(f,t,b); if(sg) x='<p>'+mayus(esc(diaSem(sg.f)))+' '+dt(sg.f).getDate()+': '+pesosC(sg.t)+'</p>'+x; }
    if(!fut&&hay){ var ac=tot(pre+'01',f,b).t, ap=tot(pi,pf,rp).t; if(ac>0&&ap>0) x+='<p>Del 1 al '+d+': '+dlt(ac,ap)+'</p>'; }
    var tag=fut?'div':'button';
    h+='<'+tag+' class="clave'+(fut?' fut':'')+(a===b&&a===f?' on':'')+'"'+(fut?'':' data-dia="'+f+'" title="Ver los cobros de ese día"')+'><span class="d">'+d+'<small>'+esc(diaSem(f))+'</small></span><span><span class="v">'+val+'</span>'+x.replace(/<p>/g,'<p class="num">')+'</span></'+tag+'>';
  });
  $('claves').innerHTML=h;
}

/* ---------- Sección de padrones medibles ---------- */
function renderMedibles(a,b,t){
  if(!$('medC')) return;
  // Respeta los filtros de gestor y riesgo; cartera y padrón los maneja la propia sección.
  function va(r){ return (!S.g||(r.gk||'-')===S.g)&&(!S.r||r.rie===S.r); }
  var cs=Object.keys(PADRONES).sort(function(x,y){ return (CARTERAS[y]?1:0)-(CARTERAS[x]?1:0)||(x<y?-1:1); }), sel=S.c&&PADRONES[S.c]?S.c:UI.medC, lista={}, listaP={};
  if(sel&&!PADRONES[sel]) sel='';
  cs.forEach(function(c){ lista[c]=mediblesDe(c,b); listaP[c]=mediblesDe(c,CMP.b); });
  var ini=b.slice(0,8)+'01', tope=b>t?t:b, d1=a!==b&&diffDias(a,b)<=45?a:ini, enRango=d1===a&&a!==b;
  var T={}, P={}, Z={}, D={};
  cs.forEach(function(c){ T[c]={t:0,n:0,m:0,mn:0,p:{}}; P[c]=0; Z[c]={}; });
  datos.forEach(function(r){
    if(!T[r.ab]||!va(r)) return;
    var f=fechaRef(r,t); if(!f) return;
    var c=r.ab, esM=lista[c].indexOf(r.pad)>=0;
    if(esM&&f<=tope) Z[c][r.pad]=(Z[c][r.pad]||0)+r.monto;
    if(f>=a&&f<=b){ var o=T[c]; o.t+=r.monto; o.n++; if(esM){ o.m+=r.monto; o.mn++; var q=o.p[r.pad]||(o.p[r.pad]={t:0,n:0}); q.t+=r.monto; q.n++; } }
    if(!CMP.sinDatos&&f>=CMP.a&&f<=CMP.b&&listaP[c].indexOf(r.pad)>=0) P[c]+=r.monto;
    if(f>=d1&&f<=tope&&(!sel||sel===c)){
      var x=D[f]||(D[f]={}), k=!esM?'otros':sel?r.pad:c;
      x[k]=(x[k]||0)+r.monto; x.tot=(x.tot||0)+r.monto; if(esM) x.med=(x.med||0)+r.monto;
    }
  });
  var tm=0, tp=0, tt=0; cs.forEach(function(c){ tm+=T[c].m; tp+=P[c]; tt+=T[c].t; });
  $('medT').innerHTML='<b class="num">'+pesos(tm)+'</b> '+(CMP.abierto?'':dlt(tm,tp))+' <span class="cnt">'+pct(tm,tt)+'% de lo cobrado '+esc(a===b?(a===t?'hoy':'ese día'):'en el período')+'</span>';
  $('medC').innerHTML=cs.map(function(c){
    var o=T[c], max=Math.max.apply(null,lista[c].map(function(f){ return (o.p[f]||{t:0}).t; }).concat([1]));
    return '<div class="mcol"><div class="mcol-h"><h3>'+esc(c)+(CARTERAS[c]?' <small>'+esc(CARTERAS[c])+'</small>':'')+'</h3><span class="am num">'+pesos(o.m)+(CMP.abierto?'':dlt(o.m,P[c],'small'))+'</span></div>'
      +'<p class="num">'+nf0.format(o.mn)+' pagos, '+pct(o.m,o.t)+'% de lo cobrado en la cartera</p>'
      +lista[c].map(function(f){
        var q=o.p[f]||{t:0,n:0}, on=S.c===c&&S.pad===f;
        return '<button class="row'+(on?' on':'')+'" data-mp="'+esc(c+'|'+f)+'" aria-pressed="'+on+'" title="Filtrar todo el tablero por este padrón"><span class="nm num">'+fCorta(f)+'</span><span class="am num">'+pesos(q.t)+'</span>'
          +'<span class="mt"><span class="track"><i style="width:'+(q.t/max*100)+'%"></i></span><span class="num">'+nf0.format(q.n)+(q.n===1?' pago':' pagos')+', acumula '+pesosC(Z[c][f]||0)+'</span></span></button>';
      }).join('')+'</div>';
  }).join('');

  // Día por día
  var cols=sel?lista[sel]:cs;
  $('segMedC').innerHTML='<button data-mc="" aria-pressed="'+(!sel)+'">Todas</button>'+cs.map(function(c){ return '<button data-mc="'+esc(c)+'" aria-pressed="'+(sel===c)+'">'+esc(c)+'</button>'; }).join('');
  $('medDT').textContent='Medibles día por día, '+(enRango?etiquetaRango(a,tope,true):fmtFecha(b,{month:'long'}));
  var ds=[], x; for(x=tope;x>=d1;x=addDias(x,-1)) ds.push(x);
  function cel(v,cl){ return '<td class="num'+(cl?' '+cl:'')+'">'+(v?pesos(v):'<span class="nn">—</span>')+'</td>'; }
  function linea(nom,o,cl,at){ return '<tr class="'+(cl||'')+'"'+(at||'')+'><td class="l">'+nom+'</td>'+cols.map(function(k){ return cel(o[k]); }).join('')+cel(o.med,'fu')+cel(o.otros,'hide-s')+cel(o.tot,'hide-s')+'</tr>'; }
  var S0={}; ds.forEach(function(f){ var o=D[f]||{}; Object.keys(o).forEach(function(k){ S0[k]=(S0[k]||0)+o[k]; }); });
  var h='<thead><tr><th class="l">Fecha</th>'+cols.map(function(k){ return '<th>'+(sel?'Padrón '+fCorta(k).slice(0,5):esc(k))+'</th>'; }).join('')+'<th>Total medibles</th><th class="hide-s">Otros padrones</th><th class="hide-s">Total cobrado</th></tr></thead><tbody>'+linea('Total',S0,'tt');
  var lim=UI.medTodo?ds.length:10;
  ds.slice(0,lim).forEach(function(f){
    h+=linea(esc(fmtFecha(f,{weekday:'short',day:'numeric',month:'short'}).replace(/\./g,'')),D[f]||{},'pick'+(FECHAS_CLAVE.indexOf(dt(f).getDate())>=0?' kd':'')+(a===b&&f===a?' on':''),' tabindex="0" data-dia="'+f+'"');
  });
  $('medTabla').innerHTML=ds.length?h+'</tbody>':'<tbody><tr><td class="l"><div class="empty">Ese período todavía no empezó.</div></td></tr></tbody>';
  $('medMas').innerHTML=ds.length>10?'<button class="more" id="medToggle">'+(UI.medTodo?'Ver solo los últimos 10 días':'Ver los '+ds.length+' días')+'</button>':'';
}

/* ---------- Mes a mes, al mismo día ---------- */
function renderMeses(b,t){
  var dia=dt(b).getDate(), fin=esFinMes(b), ini=b.slice(0,8)+'01', ms=[], i;
  for(i=11;i>=0;i--){
    var x=masMeses(ini,-i); if(x<DATOS_DESDE) continue;
    var d=dt(x), f=iso(finMes(d.getFullYear(),d.getMonth())), c=fin?f:masMeses(b,-i);
    ms.push({a:x,f:f,v:tot(x,c,c).t,r:c<f&&c<t?tot(addDias(c,1),f,c).t:0,on:i===0});
  }
  var max=Math.max.apply(null,ms.map(function(m){ return m.v+m.r; }).concat([1])), resto=ms.some(function(m){ return m.r>0; });
  $('mT').textContent=fin?'Mes a mes, completos':'Del 1 al '+dia+' de cada mes';
  $('mL').innerHTML=resto?'<i class="sw"></i>Cobrado del 1 al '+dia+' &nbsp; <i class="sw r"></i>Resto del mes':'';
  $('meses').innerHTML=ms.map(function(m){
    var nom=fmtFecha(m.a,{month:'long',year:'numeric'});
    return '<button class="mesc'+(m.on?' on':'')+'" data-mes="'+m.a+'" title="Ver '+esc(nom)+'" aria-label="'+esc(nom+': '+pesos(m.v)+(m.r?' al día '+dia+', '+pesos(m.v+m.r)+' el mes completo':''))+'"><span class="z">'
      +(m.r>0?'<i class="r" style="height:'+(m.r/max*150)+'px"></i>':'')+'<i class="a'+(m.r>0?'':' solo')+'" style="height:'+(m.v/max*150)+'px"></i></span><span class="ml">'+esc(fmtFecha(m.a,{month:'short'}).replace('.',''))+'<b class="mv num">'+(innerWidth<680?nf0.format(m.v/1e6):pesosC(m.v))+'</b></span></button>';
  }).join('');
}

/* ---------- Gestores ---------- */
function previos(menos,fk){ var m={}; if(!CMP.sinDatos) agrupar(filas(CMP.a,CMP.b,menos),fk).forEach(function(g){ m[g.k]=g.t; }); return m; }
function celdaPrev(v,p){
  if(CMP.abierto) return p>0?'<span class="nn">'+pesosC(p)+'</span>':'<span class="nn">—</span>';
  return dlt(v,p)||'<span class="nn">—</span>';
}

function renderGestores(a,b){
  var rs=filas(a,b,'g'), gs=agrupar(rs,function(r){ return r.gk||'-'; }), tot=suma(rs), PV=previos('g',function(r){ return r.gk||'-'; });
  var q=sinAcento($('gBusq').value.trim().toLowerCase());
  var k=UI.gSort, dir=UI.gDir;
  gs.forEach(function(g){ g.nom=nomGestor(g.k==='-'?'':g.k); g.tk=g.t/g.n; g.pv=PV[g.k]||0; g.dl=CMP.abierto?g.pv:(g.pv>0?(g.t-g.pv)/g.pv:-Infinity); });
  gs.sort(function(x,y){ return y.t-x.t; });
  gs.forEach(function(g,i){ g.rk=i+1; });
  var max=gs.length?gs[0].t:1;
  if(k!=='t'||dir!==-1) gs.sort(function(x,y){ return k==='nom'?dir*x.nom.localeCompare(y.nom,'es'):(x[k]===y[k]?y.t-x.t:x[k]<y[k]?-dir:dir); });
  var vis=q?gs.filter(function(g){ return sinAcento(g.nom.toLowerCase()).indexOf(q)>=0; }):gs;
  $('gCnt').textContent=gs.length?gs.length+' con cobros':'';
  if(!vis.length){
    $('gTabla').innerHTML='<tbody><tr><td class="l"><div class="empty">'+(q?'Ningún gestor coincide con “'+esc($('gBusq').value)+'”.':'No hay cobros en este período. Probá con otro rango de fechas.')+'</div></td></tr></tbody>';
    $('gMas').innerHTML=''; return;
  }
  var lim=(UI.gTodo||q)?vis.length:18, sel=S.g;
  if(sel&&!UI.gTodo&&!q){ var pos=vis.findIndex(function(g){ return g.k===sel; }); if(pos>=lim) lim=pos+1; }
  function th(key,txt,cls){ var on=UI.gSort===key; return '<th class="'+(cls||'')+'"'+(on?' aria-sort="'+(UI.gDir<0?'descending':'ascending')+'"':'')+'><button data-gsort="'+key+'">'+txt+(on?(UI.gDir<0?' ↓':' ↑'):'')+'</button></th>'; }
  var h='<thead><tr>'+th('nom','Gestor','l')+th('t','Cobrado')+(CMP.sinDatos?'':th('dl',CMP.abierto?'El '+CMP.corto:'vs. '+CMP.corto))+th('n','Pagos','hide-s')+th('tk','Promedio','hide-s')+'<th class="hide-s">Del total</th>'+th('pendN','Pend.')+'</tr></thead><tbody>';
  vis.slice(0,lim).forEach(function(g){
    var wc=g.conf/max*100, wp=g.pendT/max*100;
    h+='<tr class="pick'+(sel===g.k?' on':'')+'" tabindex="0" data-g="'+esc(g.k)+'" aria-label="Filtrar por '+esc(g.nom)+'">'
      +'<td class="l"><span class="rk num">'+g.rk+'</span><span class="gname">'+esc(g.nom)+'</span></td>'
      +'<td><div class="barcell"><div class="track">'+(wc>0?'<i style="width:'+wc+'%"></i>':'')+(wp>0?'<i class="p" style="width:'+wp+'%"></i>':'')+'</div><span class="amt num">'+pesos(g.t)+'</span></div></td>'
      +(CMP.sinDatos?'':'<td class="num" title="'+esc(mayus(CMP.txt))+': '+pesos(g.pv)+'">'+celdaPrev(g.t,g.pv)+'</td>')
      +'<td class="num hide-s">'+nf0.format(g.n)+'</td>'
      +'<td class="num hide-s">'+pesos(g.tk)+'</td>'
      +'<td class="num hide-s">'+nf1.format(tot?g.t/tot*100:0)+'%</td>'
      +'<td class="num">'+(g.pendN?'<span class="pend">'+g.pendN+'</span>':'')+'</td></tr>';
  });
  $('gTabla').innerHTML=h+'</tbody>';
  $('gMas').innerHTML=(vis.length>18&&!q)?'<button class="more" id="gToggle">'+(UI.gTodo?'Ver solo los 18 primeros':'Ver los '+vis.length+' gestores')+'</button>':'';
}

/* ---------- Carteras / Riesgo / Padrón ---------- */
function filaLateral(dim,k,nom,sub,o,max,tot,clsBarra,pv){
  var on=S[dim]===k;
  return '<button class="row'+(on?' on':'')+'" data-dim="'+dim+'" data-k="'+esc(k)+'" aria-pressed="'+on+'">'
    +'<span class="nm">'+nom+(sub?' <small>'+esc(sub)+'</small>':'')+'</span>'
    +'<span class="am num">'+pesos(o.t)+(CMP.abierto?'':dlt(o.t,pv||0,'small'))+'</span>'
    +'<span class="mt"><span class="track"><i class="'+(clsBarra||'')+'" style="width:'+(max?o.t/max*100:0)+'%"></i></span>'
    +'<span class="num">'+nf0.format(o.n)+' pagos, '+pct(o.t,tot)+'%</span></span></button>';
}
function renderCarteras(a,b){
  var PV=previos('c',function(r){ return r.ab||'-'; }), rs=filas(a,b,'c'), gs=agrupar(rs,function(r){ return r.ab||'-'; }), tot=suma(rs);
  gs.sort(function(x,y){ if((x.k==='-')!==(y.k==='-')) return x.k==='-'?1:-1; return x.k<y.k?-1:1; });
  var max=Math.max.apply(null,gs.map(function(g){ return g.t; }).concat([1]));
  $('cRows').innerHTML=gs.length?gs.map(function(g){
    return filaLateral('c',g.k,esc(g.k==='-'?'Sin cartera':g.k),CARTERAS[g.k]||'',g,max,tot,'',PV[g.k]);
  }).join(''):'<div class="empty">Sin cobros en este período.</div>';
}
function renderRiesgo(a,b){
  var PV=previos('r',function(r){ return r.rie; }), rs=filas(a,b,'r'), m={}, tot=suma(rs);
  agrupar(rs,function(r){ return r.rie; }).forEach(function(g){ m[g.k]=g; });
  var orden=['ALTO','MEDIO','BAJO','ND'].filter(function(k){ return m[k]; });
  var max=Math.max.apply(null,orden.map(function(k){ return m[k].t; }).concat([1]));
  $('rRows').innerHTML=orden.length?orden.map(function(k){
    return filaLateral('r',k,'<i class="dot '+k+'"></i>'+NOM_RIESGO[k],'',m[k],max,tot,k,PV[k]);
  }).join(''):'<div class="empty">Sin cobros en este período.</div>';
}
function renderPadrones(a,b){
  var rs=filas(a,b,'pad'), gs=agrupar(rs,function(r){ return r.pad||'-'; }), tot=suma(rs);
  if(UI.pOrd==='monto') gs.sort(function(x,y){ return y.t-x.t; });
  else gs.sort(function(x,y){ var ax=/^\d{4}-/.test(x.k), ay=/^\d{4}-/.test(y.k); if(ax!==ay) return ax?-1:1; return x.k<y.k?1:-1; });
  $('pCnt').textContent=gs.length?gs.length+' con cobros':'';
  if(!gs.length){ $('pRows').innerHTML='<div class="empty">Sin cobros en este período.</div>'; $('pMas').innerHTML=''; return; }
  var lim=UI.pTodo?gs.length:7;
  if(S.pad&&!UI.pTodo){ var pos=gs.findIndex(function(g){ return g.k===S.pad; }); if(pos>=lim) lim=pos+1; }
  $('pRows').innerHTML=gs.slice(0,lim).map(function(g){
    var on=S.pad===g.k, mix='';
    ['ALTO','MEDIO','BAJO','ND'].forEach(function(k){ if(g[k]>0) mix+='<i class="'+k+'" style="width:'+(g[k]/g.t*100)+'%" title="'+NOM_RIESGO[k]+': '+pesos(g[k])+'"></i>'; });
    return '<button class="row'+(on?' on':'')+'" data-dim="pad" data-k="'+esc(g.k)+'" aria-pressed="'+on+'">'
      +'<span class="nm num">'+esc(nomPadron(g.k==='-'?'':g.k))+'</span><span class="am num">'+pesos(g.t)+'</span>'
      +'<span class="mt"><span class="mix">'+mix+'</span><span class="num">'+nf0.format(g.n)+' pagos, '+pct(g.t,tot)+'%</span></span></button>';
  }).join('');
  $('pMas').innerHTML=gs.length>7?'<button class="more" id="pToggle">'+(UI.pTodo?'Ver solo los 7 primeros':'Ver los '+gs.length+' padrones')+'</button>':'';
}

/* ---------- Pagos ---------- */
var pagosVista=[];
function renderPagos(rs){
  var qRaw=$('dBusq').value.trim(), q=sinAcento(qRaw.toLowerCase()), nota=$('dNota'), t=hoy();
  var global=/^\d{6,}$/.test(q), base=rs;
  if(global){
    base=datos.filter(function(r){ return r.dni.indexOf(q)>=0||r.dniO.indexOf(q)>=0; });
    nota.hidden=false; nota.textContent='Buscando el DNI '+qRaw+' en toda la planilla, sin importar el período ni los filtros.';
  } else {
    nota.hidden=true;
    if(q) base=rs.filter(function(r){ return r.dni.indexOf(q)>=0||r.dniO.indexOf(q)>=0||sinAcento(nomGestor(r.gk).toLowerCase()).indexOf(q)>=0||r.nro.toLowerCase().indexOf(q)>=0; });
  }
  var k=UI.dSort, dir=UI.dDir;
  var val={ f:function(r){ return fechaRef(r,t); }, fp:function(r){ return r.fp; }, dni:function(r){ return r.dni; }, g:function(r){ return nomGestor(r.gk).toLowerCase(); }, m:function(r){ return r.monto; } }[k];
  base=base.slice().sort(function(x,y){ var vx=val(x), vy=val(y); if(vx===vy) return y.monto-x.monto; return (vx<vy?-1:1)*dir; });
  pagosVista=base;
  $('dCnt').textContent=nf0.format(base.length)+(base.length===1?' pago':' pagos')+', '+pesos(suma(base));
  if(!base.length){
    $('dTabla').innerHTML='<tbody><tr><td class="l"><div class="empty">'+(q?'Ningún pago coincide con “'+esc(qRaw)+'”'+(global?'.':' en este período. Para buscar en toda la planilla escribí el DNI completo.'):'No hay pagos en este período.')+'</div></td></tr></tbody>';
    $('dPie').innerHTML=''; return;
  }
  function th(key,txt,cls){ var on=UI.dSort===key; return '<th class="'+(cls||'')+'"'+(on?' aria-sort="'+(UI.dDir<0?'descending':'ascending')+'"':'')+'><button data-dsort="'+key+'">'+txt+(on?(UI.dDir<0?' ↓':' ↑'):'')+'</button></th>'; }
  var h='<thead><tr>'+th('fp','Transferencia','l')+th('f','Imputación','l')+th('dni','DNI','l')+th('g','Gestor','l')+'<th class="l hide-s">Cartera</th><th class="l hide-s">Padrón</th><th class="l hide-s">Riesgo</th>'+th('m','Monto')+'</tr></thead><tbody>';
  base.slice(0,UI.dLim).forEach(function(r){
    h+='<tr><td class="l num">'+(r.fp?fCorta(r.fp):'<span class="pend" title="Fecha mal cargada en la fila '+r.fila+'">'+esc(r.fpRaw||'sin fecha')+'</span>')+'</td>'
      +'<td class="l num">'+(r.pend?'<span class="pend">Pendiente</span>':(r.ad?fCorta(r.ad):esc(r.adRaw)))+'</td>'
      +'<td class="l num">'+esc(r.dni)+'</td>'
      +'<td class="l">'+esc(nomGestor(r.gk))+'</td>'
      +'<td class="l hide-s">'+esc(r.ab||'—')+'</td>'
      +'<td class="l num hide-s">'+esc(r.pad?nomPadron(r.pad):'—')+'</td>'
      +'<td class="l hide-s"><span class="tag"><i class="dot '+r.rie+'"></i>'+NOM_RIESGO[r.rie]+'</span></td>'
      +'<td class="num"><b style="font-weight:600">'+pesos(r.monto)+'</b></td></tr>';
  });
  $('dTabla').innerHTML=h+'</tbody>';
  var mostrados=Math.min(UI.dLim,base.length);
  $('dPie').innerHTML='<span>Mostrando '+nf0.format(mostrados)+' de '+nf0.format(base.length)+'</span>'
    +(base.length>mostrados?'<button class="btn" id="dMas">Mostrar 100 más</button>':'');
}

/* ---------- Calidad de datos ---------- */
function abrirCalidad(){
  var Q=calidad;
  function bloque(tit,rs,ayuda,cols){
    if(!rs.length) return '';
    var h='<details class="q"><summary>'+esc(tit)+'<span>'+nf0.format(rs.length)+'</span></summary><div class="tblwrap"><table><thead><tr><th class="l">Fila</th><th class="l">DNI</th>';
    cols.forEach(function(c){ h+='<th class="l">'+c[0]+'</th>'; });
    h+='<th>Monto</th></tr></thead><tbody>';
    rs.slice(0,150).forEach(function(r){
      h+='<tr><td class="l num">'+r.fila+'</td><td class="l num">'+esc(r.dni)+'</td>';
      cols.forEach(function(c){ h+='<td class="l">'+esc(c[1](r))+'</td>'; });
      h+='<td class="num">'+pesos(r.monto)+'</td></tr>';
    });
    return h+'</tbody></table></div><small>'+esc(ayuda)+(rs.length>150?' Se muestran las primeras 150.':'')+'</small></details>';
  }
  var h='<p>Son filas de la planilla con algún dato que el tablero no puede leer bien. El número de fila es el de la hoja 2026, para ubicarlas rápido. Los totales por imputación no cambian; estas filas pueden faltar o quedar mal ubicadas en algunos desgloses.</p>';
  h+=bloque('Fecha de transferencia mal cargada',Q.fecha,'No aparecen cuando mirás por fecha de transferencia.',[['Fecha cargada',function(r){ return r.fpRaw||'(vacía)'; }],['Gestor',function(r){ return r.gsRaw; }]]);
  h+=bloque('Sin gestor, o con un DNI en la columna Gestor',Q.sinGestor,'Se suman como “Sin gestor”.',[['Gestor cargado',function(r){ return r.gsRaw||'(vacío)'; }],['Transferencia',function(r){ return r.fpRaw; }]]);
  h+=bloque('Nombre de gestor que aparece 3 veces o menos',Q.raros,'Puede ser un error de tipeo: figura como un gestor aparte.',[['Gestor cargado',function(r){ return r.gsRaw; }],['Transferencia',function(r){ return r.fpRaw; }]]);
  h+=bloque('Sin cartera (columna Abogado vacía)',Q.sinCartera,'Suele pasar cuando el DNI no está en el Maestro.',[['Gestor',function(r){ return r.gsRaw; }],['Transferencia',function(r){ return r.fpRaw; }]]);
  h+=bloque('“Se cargó” con un texto que no es fecha',Q.marcado,'Cuentan como confirmados, pero no entran en ningún día por imputación.',[['Se cargó',function(r){ return r.adRaw; }],['Transferencia',function(r){ return r.fpRaw; }]]);
  h+='<p style="margin-top:12px">Además, '+nf0.format(Q.sinRiesgo)+' pagos no tienen riesgo, '+nf0.format(Q.sinPadron)+' no tienen padrón y '+nf0.format(Q.chico.length)+' son por menos de $1.000.</p>';
  $('dlgT').textContent='Filas para revisar en la planilla'; $('dlgB').innerHTML=h;
  $('dlg').showModal();
}

/* ---------- Exportar ---------- */
function nombreArchivo(pref){
  var R=rango();
  return 'MG_'+pref+'_'+(S.m==='imp'?'Imputacion':'Transferencia')+'_'+(R[0]===R[1]?R[0]:R[0]+'_al_'+R[1])+'.xlsx';
}
function exportar(completo){
  $('menuExp').open=false;
  if(typeof XLSX==='undefined'){ aviso('Todavía se está cargando el exportador. Probá de nuevo en unos segundos.'); return; }
  var R=rango(), rs=filas(R[0],R[1],null), filasX, cols;
  if(!rs.length){ aviso('No hay pagos para exportar en este período.'); return; }
  if(!completo){
    filasX=[['DNI TIT ci+','EMPRESA','FECHAPAGO','TIPOPAGO','MONTO','TRANSF O DEP','NRO.OPERACION','DNI ORIGEN','CTA DESTINO','Abogado']];
    rs.forEach(function(r){ filasX.push([r.dni,r.emp,r.fp,r.tipo,r.monto,r.transf,r.nro,r.dniO,r.cta,r.abRaw||'Sin asignar']); });
    cols=[14,25,12,12,14,12,16,14,14,20];
  } else {
    filasX=[['DNI','EMPRESA','FECHA TRANSFERENCIA','FECHA IMPUTACION','ESTADO','MONTO','TIPOPAGO','TRANSF O DEP','NRO.OPERACION','DNI ORIGEN','CTA DESTINO','CARTERA','GESTOR','PADRON','RIESGO','FILA PLANILLA']];
    rs.forEach(function(r){ filasX.push([r.dni,r.emp,r.fp||r.fpRaw,r.ad||r.adRaw,r.pend?'Pendiente':'Confirmado',r.monto,r.tipo,r.transf,r.nro,r.dniO,r.cta,r.ab,nomGestor(r.gk),r.pad?nomPadron(r.pad):'',r.rie==='ND'?'':r.rie,r.fila]); });
    cols=[12,10,18,18,12,14,9,12,16,12,12,10,16,12,9,12];
  }
  var ws=XLSX.utils.aoa_to_sheet(filasX);
  ws['!cols']=cols.map(function(w){ return {wch:w}; });
  var wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'Cobranzas');
  XLSX.writeFile(wb,nombreArchivo(completo?'Detalle':'Pagos').replace('MG_Pagos_','MG_'));
}
function aviso(t){ var b=$('errBox'); b.textContent=t; b.classList.add('show'); setTimeout(function(){ b.classList.remove('show'); },5000); }

/* =====================================================================
   Eventos
   ===================================================================== */
function mover(sig){
  var R=rango(), a=R[0], b=R[1], da=dt(a), db=dt(b), na, nb;
  var mesEntero=da.getDate()===1&&da.getMonth()===db.getMonth()&&da.getFullYear()===db.getFullYear()&&(b===iso(finMes(db.getFullYear(),db.getMonth()))||b===hoy());
  if(mesEntero){
    var pm=new Date(da.getFullYear(),da.getMonth()+sig,1,12);
    na=iso(pm); nb=iso(finMes(pm.getFullYear(),pm.getMonth()));
    if(nb>hoy()&&na<=hoy()) nb=hoy();
  } else { var n=diffDias(a,b)+1; na=addDias(a,sig*n); nb=addDias(b,sig*n); }
  set({p:'x',desde:na,hasta:nb});
}
document.addEventListener('click',function(e){
  var t=e.target, x;
  if((x=t.closest('#segPeriodo button'))) return set({p:x.dataset.p});
  if((x=t.closest('#segModo button'))) return set({m:x.dataset.m});
  if((x=t.closest('#segVista button'))){ UI.vista=x.dataset.v; try{ localStorage.setItem('mg_vista',UI.vista); }catch(_){} return render(); }
  if((x=t.closest('#segMed button'))) return set({med:x.dataset.d});
  if((x=t.closest('[data-mc]'))){ UI.medC=x.dataset.mc; return S.c&&S.c!==UI.medC?set({c:'',pad:''}):render(); }
  if((x=t.closest('[data-mp]'))){ var mp=x.dataset.mp.split('|'); return S.c===mp[0]&&S.pad===mp[1]?set({c:'',pad:''}):set({c:mp[0],pad:mp[1]}); }
  if(t.closest('#medToggle')){ UI.medTodo=!UI.medTodo; return render(); }
  if((x=t.closest('[data-dia]'))) return set({p:'x',desde:x.dataset.dia,hasta:x.dataset.dia});
  if((x=t.closest('[data-mes]'))){ var md=dt(x.dataset.mes), mf=iso(finMes(md.getFullYear(),md.getMonth())); return x.dataset.mes.slice(0,7)===hoy().slice(0,7)?set({p:'mes'}):set({p:'x',desde:x.dataset.mes,hasta:mf}); }
  if(t.closest('#btnTabla')) return cargadoAlguna&&abrirTabla();
  if((x=t.closest('#segPad button'))){ UI.pOrd=x.dataset.o; UI.pTodo=false; return render(); }
  if((x=t.closest('[data-quitar]'))){ var d=x.dataset.quitar; return set(d==='*'?{c:'',r:'',pad:'',g:'',med:''}:(function(){ var o={}; o[d]=''; return o; })()); }
  if((x=t.closest('.row[data-dim]'))) return toggle(x.dataset.dim,x.dataset.k);
  if((x=t.closest('[data-gsort]'))){ var k=x.dataset.gsort; if(UI.gSort===k) UI.gDir=-UI.gDir; else { UI.gSort=k; UI.gDir=k==='nom'?1:-1; } return render(); }
  if((x=t.closest('[data-dsort]'))){ var k2=x.dataset.dsort; if(UI.dSort===k2) UI.dDir=-UI.dDir; else { UI.dSort=k2; UI.dDir=(k2==='dni'||k2==='g')?1:-1; } return render(); }
  if((x=t.closest('tr[data-g]'))) return toggle('g',x.dataset.g);
  if(t.closest('#gToggle')){ UI.gTodo=!UI.gTodo; return render(); }
  if(t.closest('#pToggle')){ UI.pTodo=!UI.pTodo; return render(); }
  if(t.closest('#dMas')){ UI.dLim+=100; return render(); }
  if((x=t.closest('#chart .hit'))){ var bk=chartBuckets[+x.dataset.b]; if(bk&&bk.a&&!bk.fut){ $('tip').style.display='none'; return set({p:'x',desde:bk.a,hasta:bk.b}); } }
  if(t.closest('#btnRef')) return cargar(true);
  if(t.closest('#stepPrev')) return mover(-1);
  if(t.closest('#stepNext')) return mover(1);
  if(t.closest('#expClasico')) return exportar(false);
  if(t.closest('#expCompleto')) return exportar(true);
  if(t.closest('#btnCalidad')) return abrirCalidad();
  if(t.closest('#dlgX')||t===$('dlg')) return $('dlg').close();
  if(!t.closest('#menuExp')) $('menuExp').open=false;
});
document.addEventListener('keydown',function(e){
  if((e.key==='Enter'||e.key===' ')&&e.target.matches&&e.target.matches('tr.pick')){ e.preventDefault(); e.target.click(); }
});
['fDesde','fHasta'].forEach(function(id){
  $(id).addEventListener('change',function(){
    var a=$('fDesde').value, b=$('fHasta').value;
    if(!a||!b) return;
    if(a>b){ if(id==='fDesde') b=a; else a=b; }
    set({p:'x',desde:a,hasta:b});
  });
});
$('gBusq').addEventListener('input',function(){ if(cargadoAlguna){ var R=rango(); renderGestores(R[0],R[1]); } });
$('dBusq').addEventListener('input',function(){ if(cargadoAlguna){ UI.dLim=50; var R=rango(); renderPagos(filas(R[0],R[1],null)); } });

var tip=$('tip');
$('chart').addEventListener('mousemove',function(e){
  var x=e.target.closest('.hit'); if(!x){ tip.style.display='none'; return; }
  tip.innerHTML=tipBucket(+x.dataset.b); tip.style.display='block';
  var w=tip.offsetWidth, h=tip.offsetHeight, px=e.clientX+14, py=e.clientY-h-12;
  if(px+w>window.innerWidth-8) px=e.clientX-w-14;
  if(py<8) py=e.clientY+16;
  tip.style.left=px+'px'; tip.style.top=py+'px';
});
$('chart').addEventListener('mouseleave',function(){ tip.style.display='none'; });

var rz; window.addEventListener('resize',function(){ clearTimeout(rz); rz=setTimeout(function(){ if(cargadoAlguna){ var R=rango(); renderChart(R[0],R[1],hoy()); renderMeses(R[1],hoy()); } },120); });
window.addEventListener('hashchange',function(){ leerHash(); render(); });
document.addEventListener('visibilitychange',function(){ if(!document.hidden&&ultimaLectura&&Date.now()-ultimaLectura>REFRESCO_MS) cargar(); });
setInterval(function(){ if(!document.hidden) cargar(); },REFRESCO_MS);

try{ if(localStorage.getItem('mg_vista')==='acum') UI.vista='acum'; }catch(_){}
leerHash();
render();
cargar();