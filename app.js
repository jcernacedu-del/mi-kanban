/* ============================================================
   KANBAN PLANNER — app.js
   Aplicación Web Progresiva de gestión de tareas tipo Kanban
   Para uso con Google Apps Script como backend API

   Estructura:
   1. CONFIGURACIÓN
   2. ESTADO DE LA APLICACIÓN
   3. FUNCIONES DE API (Google Apps Script)
   4. GESTIÓN DE CACHÉ (localStorage)
   5. GESTIÓN DE ETIQUETAS
   6. FUNCIONES DE UI — TABLERO KANBAN
   7. FUNCIONES DE UI — DRAWER DE TAREA
   8. FUNCIONES DE UI — PANEL ETIQUETAS
   9. FUNCIONES DE UI — UTILIDADES
   10. INICIALIZACIÓN
   ============================================================ */


// ============================================================
// SECCIÓN 1: CONFIGURACIÓN
// ============================================================

// ⚠️ PASO 1: Cambia este token por uno secreto personalizado.
//    Usa una cadena larga y aleatoria (ej: "K3n4#xZ8!mQpL2r").
//    Debe coincidir EXACTAMENTE con SECRET_TOKEN en Code.gs (el GAS).
const SECRET_TOKEN = 'L1m4.2026Jc1';

// ⚠️ PASO 2: Pega aquí la URL de tu Google Apps Script Web App.
//    La obtienes en GAS → Implementar → Administrar implementaciones → copiar URL
//    Ejemplo: 'https://script.google.com/macros/s/AKfycbxXXXXXXXX/exec'
const API_URL = 'https://script.google.com/macros/s/AKfycbwl5iY2pQOs95tshtV08pjfRSvk9cPqHFr_fmiyalO2wq3A9OGP2zwJMMlPgvRPXi0r/exec';

// Claves de localStorage
const CLAVE_CACHE    = 'planner_cache';
const CLAVE_ETIQUETAS = 'planner_tags';

// Definición de las 5 columnas del tablero (en orden)
const COLUMNAS_KANBAN = [
  { id: 'Inbox',                  nombre: 'Inbox',                  icono: '◉' },
  { id: 'En Cola',                nombre: 'En Cola',                icono: '◎' },
  { id: 'En Proceso',             nombre: 'En Proceso',             icono: '◈' },
  { id: 'Esperando / Bloqueado',  nombre: 'Esperando / Bloqueado',  icono: '⊘' },
  { id: 'Hecho',                  nombre: 'Hecho',                  icono: '◆' },
];

// Color de borde izquierdo para cada columna en las tarjetas
const COLOR_COLUMNA = {
  'Inbox':                 '#4f8ef7',
  'En Cola':               '#7c5cbf',
  'En Proceso':            '#22c55e',
  'Esperando / Bloqueado': '#f59e0b',
  'Hecho':                 '#3f3f50',
};


// ============================================================
// SECCIÓN 2: ESTADO DE LA APLICACIÓN
// ============================================================

const estado = {
  tareas:          [],        // Array completo de tareas del tablero
  etiquetas:       [],        // Array de etiquetas definidas por el usuario
  tareaActual:     null,      // Tarea abierta en el drawer (objeto completo)
  filtroEtiqueta:  '',        // ID de etiqueta activa para filtrado
  tableroVisible:  false,     // ¿El tablero es visible en móvil?
  sincronizando:   false,     // ¿Hay fetch activo en este momento?
  esNuevaTarea:    false,     // ¿El drawer está creando una tarea nueva?
};


// ============================================================
// SECCIÓN 3: FUNCIONES DE API (Google Apps Script)
// ============================================================

/**
 * Obtiene todas las tareas desde el servidor GAS.
 * Lanza un error si la respuesta no es OK o si hay error en los datos.
 */
async function obtenerTareasDeServidor() {
  const url = `${API_URL}?token=${encodeURIComponent(SECRET_TOKEN)}&accion=listar`;
  const respuesta = await fetch(url, {
    method: 'GET',
    redirect: 'follow', // Necesario porque GAS hace redirect al ejecutarse
  });
  if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
  const datos = await respuesta.json();
  if (datos.error) throw new Error(datos.error);
  return datos.tareas || [];
}

/**
 * Crea una nueva tarea en Google Sheets.
 * @param {Object} datosTarea - Objeto con los campos de la tarea
 */
async function crearTareaEnServidor(datosTarea) {
  const cuerpo = { token: SECRET_TOKEN, accion: 'crear', ...datosTarea };
  const respuesta = await fetch(API_URL, {
    method: 'POST',
    redirect: 'follow',
    body: JSON.stringify(cuerpo),
  });
  if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
  const datos = await respuesta.json();
  if (datos.error) throw new Error(datos.error);
  return datos; // { ok: true, id: 'T...' }
}

/**
 * Actualiza una tarea existente en Google Sheets.
 * Solo se envían los campos que se desean actualizar más el ID.
 * @param {Object} datosTarea - Debe incluir el campo ID
 */
async function actualizarTareaEnServidor(datosTarea) {
  const cuerpo = { token: SECRET_TOKEN, accion: 'actualizar', ...datosTarea };
  const respuesta = await fetch(API_URL, {
    method: 'POST',
    redirect: 'follow',
    body: JSON.stringify(cuerpo),
  });
  if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
  const datos = await respuesta.json();
  if (datos.error) throw new Error(datos.error);
  return datos;
}

/**
 * Elimina una tarea de Google Sheets por su ID.
 * @param {string} id - El ID de la tarea (ej: "T1718...")
 */
async function eliminarTareaEnServidor(id) {
  const cuerpo = { token: SECRET_TOKEN, accion: 'eliminar', ID: id };
  const respuesta = await fetch(API_URL, {
    method: 'POST',
    redirect: 'follow',
    body: JSON.stringify(cuerpo),
  });
  if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
  const datos = await respuesta.json();
  if (datos.error) throw new Error(datos.error);
  return datos;
}


// ============================================================
// SECCIÓN 4: GESTIÓN DE CACHÉ (localStorage)
// ============================================================

/** Guarda el estado completo del tablero en localStorage */
function guardarCache() {
  try {
    localStorage.setItem(CLAVE_CACHE, JSON.stringify(estado.tareas));
  } catch (e) {
    console.warn('[Planner] No se pudo guardar caché:', e);
  }
}

/** Carga las tareas guardadas en caché (si existen) */
function cargarCache() {
  try {
    const datos = localStorage.getItem(CLAVE_CACHE);
    if (datos) {
      estado.tareas = JSON.parse(datos);
      return true;
    }
  } catch (e) {
    console.warn('[Planner] Caché inválido, ignorando:', e);
  }
  return false;
}

/**
 * Sincroniza con el servidor en segundo plano.
 * Muestra el resultado sin bloquear la UI.
 */
async function sincronizarEnBackground() {
  if (estado.sincronizando) return;
  estado.sincronizando = true;
  actualizarIndicadorConexion('sincronizando');

  try {
    const tareasNuevas = await obtenerTareasDeServidor();
    estado.tareas = tareasNuevas;
    guardarCache();
    renderizarTablero();
    actualizarIndicadorConexion('online');
    ocultarBannerOffline();
  } catch (err) {
    console.warn('[Planner] Fallo sincronización:', err.message);
    actualizarIndicadorConexion('offline');
    mostrarBannerOffline();
  } finally {
    estado.sincronizando = false;
  }
}


// ============================================================
// SECCIÓN 5: GESTIÓN DE ETIQUETAS
// ============================================================

/** Carga las etiquetas desde localStorage */
function cargarEtiquetas() {
  try {
    const datos = localStorage.getItem(CLAVE_ETIQUETAS);
    estado.etiquetas = datos ? JSON.parse(datos) : [];
  } catch (e) {
    estado.etiquetas = [];
  }
}

/** Guarda las etiquetas en localStorage */
function guardarEtiquetas() {
  localStorage.setItem(CLAVE_ETIQUETAS, JSON.stringify(estado.etiquetas));
}

/**
 * Crea una nueva etiqueta con nombre y color.
 * @param {string} nombre - Nombre de la etiqueta
 * @param {string} color  - Color hex (ej: "#4f8ef7")
 */
function agregarEtiqueta(nombre, color) {
  const id = 'tag_' + Date.now();
  estado.etiquetas.push({ id, nombre: nombre.trim(), color });
  guardarEtiquetas();
  actualizarFiltroEtiquetas();
}

/**
 * Elimina una etiqueta por su ID.
 * @param {string} id - ID de la etiqueta a eliminar
 */
function eliminarEtiqueta(id) {
  estado.etiquetas = estado.etiquetas.filter(e => e.id !== id);
  guardarEtiquetas();
  actualizarFiltroEtiquetas();
  // Si había filtro activo con esta etiqueta, limpiarlo
  if (estado.filtroEtiqueta === id) {
    estado.filtroEtiqueta = '';
    document.getElementById('filtroEtiqueta').value = '';
  }
}

/** Actualiza el selector de filtro de etiquetas en el header */
function actualizarFiltroEtiquetas() {
  const select = document.getElementById('filtroEtiqueta');
  // Guardar valor actual
  const valorActual = select.value;

  // Limpiar opciones (dejando solo "Todas")
  while (select.options.length > 1) select.remove(1);

  // Agregar etiquetas disponibles
  estado.etiquetas.forEach(etiqueta => {
    const opcion = document.createElement('option');
    opcion.value = etiqueta.id;
    opcion.textContent = etiqueta.nombre;
    select.appendChild(opcion);
  });

  // Restaurar selección si sigue siendo válida
  if (valorActual && estado.etiquetas.some(e => e.id === valorActual)) {
    select.value = valorActual;
  }
}

/** Obtiene objeto de etiqueta por ID o por nombre */
function buscarEtiqueta(idONombre) {
  return estado.etiquetas.find(
    e => e.id === idONombre || e.nombre === idONombre
  );
}


// ============================================================
// SECCIÓN 6: FUNCIONES DE UI — TABLERO KANBAN
// ============================================================

/**
 * Renderiza (o re-renderiza) el tablero completo.
 * Crea las columnas si no existen aún, luego rellena las tarjetas.
 */
function renderizarTablero() {
  const contenedorTablero = document.getElementById('tableroKanban');

  // Primera vez: crear las columnas
  if (!contenedorTablero.querySelector('.columna-kanban')) {
    crearColumnasTablero(contenedorTablero);
  }

  // Filtrar tareas según etiqueta activa
  const tareasVisibles = filtrarTareasActuales();

  // Renderizar tarjetas por columna
  COLUMNAS_KANBAN.forEach(columna => {
    const cuerpoColumna = document.getElementById(`col-${limpiarIdHTML(columna.id)}`);
    if (!cuerpoColumna) return;

    const tareasDeColumna = tareasVisibles.filter(t => t.Estado === columna.id);

    // Actualizar contador
    const contador = document.querySelector(`[data-contador="${columna.id}"]`);
    if (contador) {
      // Contar siempre todas las tareas (no solo las filtradas) para el contador
      const totalEnColumna = estado.tareas.filter(t => t.Estado === columna.id).length;
      contador.textContent = totalEnColumna;
    }

    // Limpiar y re-renderizar tarjetas
    cuerpoColumna.innerHTML = '';

    if (tareasDeColumna.length === 0) {
      const vacia = document.createElement('div');
      vacia.className = 'columna__vacia';
      vacia.textContent = estado.filtroEtiqueta ? 'Sin resultados' : '—';
      cuerpoColumna.appendChild(vacia);
    } else {
      tareasDeColumna.forEach((tarea, indice) => {
        const elementoTarjeta = crearElementoTarjeta(tarea);
        // Escalonar animación de entrada
        elementoTarjeta.style.animationDelay = `${indice * 30}ms`;
        cuerpoColumna.appendChild(elementoTarjeta);
      });
    }
  });

  // Inicializar (o reinicializar) SortableJS
  inicializarDragDrop();
}

/**
 * Crea la estructura HTML de las 5 columnas y las inserta en el tablero.
 * @param {HTMLElement} contenedor - El elemento #tableroKanban
 */
function crearColumnasTablero(contenedor) {
  contenedor.innerHTML = '';
  COLUMNAS_KANBAN.forEach(columna => {
    const divColumna = document.createElement('div');
    divColumna.className = 'columna-kanban' +
      (columna.id === 'Esperando / Bloqueado' ? ' columna-kanban--bloqueada' : '');
    divColumna.setAttribute('data-estado', columna.id);

    divColumna.innerHTML = `
      <div class="columna__encabezado">
        <div class="columna__info">
          <span class="columna__icono">${columna.icono}</span>
          <span class="columna__nombre">${columna.nombre}</span>
        </div>
        <span class="columna__contador" data-contador="${columna.id}">0</span>
      </div>
      <div class="columna__cuerpo" id="col-${limpiarIdHTML(columna.id)}" data-estado="${columna.id}">
      </div>
    `;
    contenedor.appendChild(divColumna);
  });
}

/**
 * Crea el elemento DOM de una tarjeta de tarea.
 * @param {Object} tarea - Objeto tarea con todos sus campos
 * @returns {HTMLElement}
 */
function crearElementoTarjeta(tarea) {
  const div = document.createElement('div');
  div.className = 'tarjeta';
  div.setAttribute('data-id', tarea.ID);
  div.setAttribute('data-estado', tarea.Estado);
  div.setAttribute('role', 'button');
  div.setAttribute('tabindex', '0');
  div.setAttribute('aria-label', `Tarea: ${tarea.Titulo}`);

  // Color de borde izquierdo según columna
  div.style.borderLeftColor = COLOR_COLUMNA[tarea.Estado] || '#4f8ef7';

  // Parsear etiquetas y checklist (vienen como strings JSON del GAS)
  let etiquetas = [];
  let checklist = [];
  try { etiquetas = JSON.parse(tarea.Etiquetas || '[]'); } catch(e) {}
  try { checklist = JSON.parse(tarea.Checklist || '[]'); } catch(e) {}

  // Construir chip de prioridad
  const prioridad = tarea.Prioridad || 'Media';
  const clasePrioridad = {
    'Alta': 'chip-prioridad--alta',
    'Media': 'chip-prioridad--media',
    'Baja': 'chip-prioridad--baja',
  }[prioridad] || 'chip-prioridad--baja';

  // Construir indicador de fecha de vencimiento
  const chipFecha = construirChipFecha(tarea.FechaVencimiento, tarea.Estado);

  // Construir chips de etiquetas
  const chipsEtiquetas = etiquetas.map(nombreOId => {
    const etiquetaObj = buscarEtiqueta(nombreOId);
    if (!etiquetaObj) {
      return `<span class="chip-etiqueta" style="background:rgba(85,85,112,0.2);color:#8888a0;border-color:rgba(85,85,112,0.3)">${nombreOId}</span>`;
    }
    const colorFondo = hexaArgb(etiquetaObj.color, 0.15);
    const colorBorde = hexaArgb(etiquetaObj.color, 0.3);
    return `<span class="chip-etiqueta" style="background:${colorFondo};color:${etiquetaObj.color};border-color:${colorBorde}">${etiquetaObj.nombre}</span>`;
  }).join('');

  // Indicador de checklist (ej: 2/5)
  let indicadorChecklist = '';
  if (checklist.length > 0) {
    const completados = checklist.filter(i => i.done).length;
    indicadorChecklist = `
      <span class="tarjeta__checklist-indicador" title="Checklist: ${completados}/${checklist.length}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="9 11 12 14 22 4"/>
          <path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/>
        </svg>
        ${completados}/${checklist.length}
      </span>`;
  }

  div.innerHTML = `
    <div class="tarjeta__cabecera">
      <span class="chip-prioridad ${clasePrioridad}">${prioridad}</span>
      ${chipFecha}
    </div>
    <p class="tarjeta__titulo">${escapeHtml(tarea.Titulo)}</p>
    <div class="tarjeta__pie">
      <div class="tarjeta__etiquetas">${chipsEtiquetas}</div>
      ${indicadorChecklist}
    </div>
  `;

  // Abrir drawer al hacer clic
  div.addEventListener('click', () => abrirDrawer(tarea));
  div.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      abrirDrawer(tarea);
    }
  });

  return div;
}

/**
 * Construye el chip de fecha de vencimiento con su color semántico.
 * @param {string} fechaStr - La fecha en formato "YYYY-MM-DD" o similar
 * @param {string} estadoTarea - Estado actual de la tarea
 * @returns {string} HTML del chip
 */
function construirChipFecha(fechaStr, estadoTarea) {
  if (!fechaStr || !fechaStr.trim() || estadoTarea === 'Hecho') return '';

  // Parsear fecha evitando problemas de zona horaria
  const partes = fechaStr.split(/[-/]/);
  if (partes.length < 3) return '';

  const fechaVence = new Date(
    parseInt(partes[0]), parseInt(partes[1]) - 1, parseInt(partes[2])
  );
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  fechaVence.setHours(0, 0, 0, 0);

  const difDias = Math.round((fechaVence - hoy) / (1000 * 60 * 60 * 24));
  const iconoReloj = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`;

  if (difDias < 0) {
    const diasVencido = Math.abs(difDias);
    return `<span class="chip-vencimiento chip-vencimiento--vencido" title="Tarea vencida">
      ${iconoReloj} Vencido hace ${diasVencido} día${diasVencido !== 1 ? 's' : ''}
    </span>`;
  }
  if (difDias === 0) {
    return `<span class="chip-vencimiento chip-vencimiento--hoy" title="Vence hoy">
      ${iconoReloj} Vence hoy
    </span>`;
  }
  if (difDias <= 3) {
    return `<span class="chip-vencimiento chip-vencimiento--pronto" title="Vence pronto">
      ${iconoReloj} Vence en ${difDias} día${difDias !== 1 ? 's' : ''}
    </span>`;
  }
  return `<span class="chip-vencimiento chip-vencimiento--normal" title="Vence en ${difDias} días">
    ${iconoReloj} ${difDias}d
  </span>`;
}

/**
 * Filtra las tareas según la etiqueta activa.
 * @returns {Array} Tareas que pasan el filtro
 */
function filtrarTareasActuales() {
  if (!estado.filtroEtiqueta) return estado.tareas;

  const etiquetaActiva = estado.etiquetas.find(e => e.id === estado.filtroEtiqueta);
  if (!etiquetaActiva) return estado.tareas;

  return estado.tareas.filter(tarea => {
    try {
      const etiquetasTarea = JSON.parse(tarea.Etiquetas || '[]');
      // Buscar por nombre o ID de la etiqueta
      return etiquetasTarea.some(e =>
        e === etiquetaActiva.nombre || e === etiquetaActiva.id
      );
    } catch (e) {
      return false;
    }
  });
}

/**
 * Inicializa SortableJS en cada columna para habilitar drag & drop.
 * Al soltar una tarjeta, actualiza el estado en el servidor.
 */
function inicializarDragDrop() {
  // Destruir instancias previas si existen
  document.querySelectorAll('.columna__cuerpo').forEach(cuerpoColumna => {
    if (cuerpoColumna._sortable) {
      cuerpoColumna._sortable.destroy();
    }

    const instancia = Sortable.create(cuerpoColumna, {
      group: 'tablero',            // Mismo grupo = inter-columna
      animation: 200,
      ghostClass: 'sortable-ghost',
      dragClass: 'sortable-drag',
      chosenClass: 'sortable-chosen',
      draggable: '.tarjeta',
      delay: 100,                  // Pequeño delay para evitar clic accidental
      delayOnTouchOnly: true,

      onEnd: async function(evento) {
        const idTarea     = evento.item.getAttribute('data-id');
        const estadoNuevo = evento.to.getAttribute('data-estado');
        const estadoViejo = evento.from.getAttribute('data-estado');

        // Solo actuar si cambió de columna
        if (!estadoNuevo || estadoNuevo === estadoViejo) return;

        // Actualizar en estado local primero (optimistic update)
        const tarea = estado.tareas.find(t => t.ID === idTarea);
        if (tarea) tarea.Estado = estadoNuevo;
        guardarCache();

        // Actualizar contadores de las dos columnas afectadas
        actualizarContadorColumna(estadoViejo);
        actualizarContadorColumna(estadoNuevo);

        // Sincronizar con servidor en segundo plano
        try {
          await actualizarTareaEnServidor({ ID: idTarea, Estado: estadoNuevo });
          mostrarToast(`Movida a "${estadoNuevo}"`, 'exito');
        } catch (err) {
          mostrarToast(`Error al mover tarea: ${err.message}`, 'error');
          // Revertir en caso de fallo
          if (tarea) tarea.Estado = estadoViejo;
          guardarCache();
          renderizarTablero();
        }
      },

      onMove: function(evento) {
        // Prevenir que tarjetas entren en la zona "vacía" (no es una tarjeta)
        return !evento.related.classList.contains('columna__vacia');
      },
    });

    cuerpoColumna._sortable = instancia;
  });
}

/**
 * Actualiza el contador visual de una columna.
 * @param {string} idEstado - ID del estado/columna (ej: "Inbox")
 */
function actualizarContadorColumna(idEstado) {
  const contador = document.querySelector(`[data-contador="${idEstado}"]`);
  if (contador) {
    const total = estado.tareas.filter(t => t.Estado === idEstado).length;
    contador.textContent = total;
  }
}


// ============================================================
// SECCIÓN 7: FUNCIONES DE UI — DRAWER DE TAREA
// ============================================================

/**
 * Abre el drawer lateral con los datos de una tarea.
 * @param {Object|null} tarea - Si null, abre en modo "nueva tarea"
 */
function abrirDrawer(tarea) {
  estado.esNuevaTarea = !tarea;
  estado.tareaActual  = tarea ? { ...tarea } : null;

  // Actualizar título del drawer
  const titDrawer = document.querySelector('.drawer__titulo');
  const idLabel   = document.getElementById('drawerIdTarea');
  if (estado.esNuevaTarea) {
    titDrawer.textContent = 'Nueva tarea';
    idLabel.textContent   = '';
  } else {
    titDrawer.textContent = 'Editar tarea';
    idLabel.textContent   = tarea.ID;
  }

  // Poblar campos con datos de la tarea
  poblarCamposDrawer(tarea);

  // Renderizar chips de etiquetas seleccionables
  renderizarSelectorEtiquetas(tarea);

  // Renderizar checklist
  renderizarChecklist(tarea);

  // Mostrar/ocultar botón eliminar
  document.getElementById('btnEliminarTarea').style.display =
    estado.esNuevaTarea ? 'none' : 'inline-flex';

  // Abrir panel
  document.getElementById('drawerTarea').classList.add('abierto');
  document.getElementById('drawerTarea').setAttribute('aria-hidden', 'false');
  document.getElementById('overlayDrawer').classList.add('activo');
  document.body.style.overflow = 'hidden';

  // Foco en el campo de título
  setTimeout(() => {
    document.getElementById('campoTitulo').focus();
  }, 50);
}

/**
 * Rellena los campos del formulario del drawer con los datos de la tarea.
 * @param {Object|null} tarea
 */
function poblarCamposDrawer(tarea) {
  document.getElementById('campoId').value            = tarea?.ID || '';
  document.getElementById('campoTitulo').value        = tarea?.Titulo || '';
  document.getElementById('campoEstado').value        = tarea?.Estado || 'Inbox';
  document.getElementById('campoPrioridad').value     = tarea?.Prioridad || 'Media';
  document.getElementById('campoFechaInicio').value   = normalizarFechaInput(tarea?.FechaInicio);
  document.getElementById('campoFechaVence').value    = normalizarFechaInput(tarea?.FechaVencimiento);
  document.getElementById('campoNotas').value         = tarea?.Notas || '';
}

/**
 * Renderiza los chips de etiquetas seleccionables en el drawer.
 * @param {Object|null} tarea
 */
function renderizarSelectorEtiquetas(tarea) {
  const contenedor = document.getElementById('selectorEtiquetasChips');
  contenedor.innerHTML = '';

  if (estado.etiquetas.length === 0) {
    contenedor.classList.add('vacio');
    return;
  }
  contenedor.classList.remove('vacio');

  // Etiquetas actualmente asignadas a esta tarea
  let etiquetasAsignadas = [];
  try {
    etiquetasAsignadas = JSON.parse(tarea?.Etiquetas || '[]');
  } catch (e) {}

  estado.etiquetas.forEach(etiqueta => {
    const estaSeleccionada = etiquetasAsignadas.includes(etiqueta.nombre) ||
                             etiquetasAsignadas.includes(etiqueta.id);

    const chip = document.createElement('span');
    chip.className = 'chip-etiqueta-seleccionable' + (estaSeleccionada ? ' seleccionado' : '');
    chip.textContent = etiqueta.nombre;
    chip.setAttribute('data-id-etiqueta', etiqueta.id);
    chip.setAttribute('role', 'checkbox');
    chip.setAttribute('aria-checked', estaSeleccionada.toString());
    chip.setAttribute('tabindex', '0');

    // Estilos según color de la etiqueta
    const colorFondo = hexaAArgb(etiqueta.color, 0.2);
    const colorBorde = hexaAArgb(etiqueta.color, 0.4);
    chip.style.backgroundColor = colorFondo;
    chip.style.color            = etiqueta.color;
    chip.style.borderColor      = colorBorde;

    chip.addEventListener('click', () => {
      chip.classList.toggle('seleccionado');
      const ahora = chip.classList.contains('seleccionado');
      chip.setAttribute('aria-checked', ahora.toString());
    });
    chip.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); chip.click(); }
    });

    contenedor.appendChild(chip);
  });
}

/**
 * Lee las etiquetas seleccionadas en el drawer y las devuelve como array de nombres.
 * @returns {string[]} Array de nombres de etiquetas
 */
function leerEtiquetasSeleccionadas() {
  const chips = document.querySelectorAll('#selectorEtiquetasChips .chip-etiqueta-seleccionable.seleccionado');
  return Array.from(chips).map(chip => {
    const id = chip.getAttribute('data-id-etiqueta');
    const etiqueta = estado.etiquetas.find(e => e.id === id);
    return etiqueta ? etiqueta.nombre : '';
  }).filter(Boolean);
}

/**
 * Renderiza la lista de ítems del checklist en el drawer.
 * @param {Object|null} tarea
 */
function renderizarChecklist(tarea) {
  const lista = document.getElementById('listaChecklist');
  lista.innerHTML = '';

  let items = [];
  try { items = JSON.parse(tarea?.Checklist || '[]'); } catch (e) {}

  items.forEach((item, indice) => {
    lista.appendChild(crearItemChecklist(item.item, item.done, indice));
  });

  actualizarProgresoChecklist();
}

/**
 * Crea el elemento DOM de un ítem del checklist.
 * @param {string}  texto    - Texto del ítem
 * @param {boolean} marcado  - Si está completado
 * @param {number}  indice   - Índice para accesibilidad
 * @returns {HTMLElement}
 */
function crearItemChecklist(texto, marcado, indice) {
  const div = document.createElement('div');
  div.className = 'checklist-item' + (marcado ? ' completado' : '');
  div.setAttribute('role', 'listitem');

  const check = document.createElement('div');
  check.className = 'checklist-item__check' + (marcado ? ' marcado' : '');
  check.setAttribute('role', 'checkbox');
  check.setAttribute('aria-checked', marcado.toString());
  check.setAttribute('aria-label', `Marcar: ${texto}`);
  check.setAttribute('tabindex', '0');

  const textoEl = document.createElement('span');
  textoEl.className = 'checklist-item__texto';
  textoEl.textContent = texto;

  const btnEliminar = document.createElement('button');
  btnEliminar.className = 'checklist-item__eliminar';
  btnEliminar.innerHTML = '×';
  btnEliminar.setAttribute('aria-label', `Eliminar: ${texto}`);
  btnEliminar.title = 'Eliminar ítem';

  // Toggle check
  const toggleCheck = () => {
    div.classList.toggle('completado');
    check.classList.toggle('marcado');
    const esAhora = check.classList.contains('marcado');
    check.setAttribute('aria-checked', esAhora.toString());
    actualizarProgresoChecklist();
  };
  check.addEventListener('click', toggleCheck);
  check.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleCheck(); }
  });

  // Eliminar ítem
  btnEliminar.addEventListener('click', () => {
    div.style.animation = 'salidaToast 150ms ease forwards';
    setTimeout(() => {
      div.remove();
      actualizarProgresoChecklist();
    }, 150);
  });

  div.appendChild(check);
  div.appendChild(textoEl);
  div.appendChild(btnEliminar);
  return div;
}

/** Lee los ítems actuales del checklist desde el DOM del drawer */
function leerChecklistDelDOM() {
  const items = document.querySelectorAll('#listaChecklist .checklist-item');
  return Array.from(items).map(item => ({
    item: item.querySelector('.checklist-item__texto').textContent,
    done: item.classList.contains('completado'),
  }));
}

/** Actualiza el texto de progreso del checklist (ej: "2 / 5") */
function actualizarProgresoChecklist() {
  const items = document.querySelectorAll('#listaChecklist .checklist-item');
  const completados = document.querySelectorAll('#listaChecklist .checklist-item.completado').length;
  const progreso = document.getElementById('checklistProgreso');
  if (items.length > 0) {
    progreso.textContent = `${completados} / ${items.length}`;
  } else {
    progreso.textContent = '';
  }
}

/** Cierra el drawer lateral */
function cerrarDrawer() {
  document.getElementById('drawerTarea').classList.remove('abierto');
  document.getElementById('drawerTarea').setAttribute('aria-hidden', 'true');
  document.getElementById('overlayDrawer').classList.remove('activo');
  document.body.style.overflow = '';
  estado.tareaActual = null;
}

/**
 * Recolecta los datos del formulario del drawer y los guarda (crear o actualizar).
 */
async function guardarTarea() {
  const titulo = document.getElementById('campoTitulo').value.trim();
  if (!titulo) {
    mostrarToast('El título es obligatorio', 'error');
    document.getElementById('campoTitulo').focus();
    return;
  }

  const datosTarea = {
    Titulo:          titulo,
    Estado:          document.getElementById('campoEstado').value,
    Prioridad:       document.getElementById('campoPrioridad').value,
    FechaInicio:     document.getElementById('campoFechaInicio').value || '',
    FechaVencimiento: document.getElementById('campoFechaVence').value || '',
    Etiquetas:       JSON.stringify(leerEtiquetasSeleccionadas()),
    Notas:           document.getElementById('campoNotas').value.trim(),
    Checklist:       JSON.stringify(leerChecklistDelDOM()),
  };

  const btnGuardar = document.getElementById('btnGuardarTarea');
  btnGuardar.disabled = true;
  btnGuardar.textContent = 'Guardando...';

  try {
    if (estado.esNuevaTarea) {
      // Crear nueva tarea
      const resultado = await crearTareaEnServidor(datosTarea);
      datosTarea.ID = resultado.id;
      estado.tareas.push(datosTarea);
      mostrarToast('Tarea creada', 'exito');
    } else {
      // Actualizar tarea existente
      datosTarea.ID = document.getElementById('campoId').value;
      await actualizarTareaEnServidor(datosTarea);
      const indice = estado.tareas.findIndex(t => t.ID === datosTarea.ID);
      if (indice !== -1) estado.tareas[indice] = datosTarea;
      mostrarToast('Tarea actualizada', 'exito');
    }
    guardarCache();
    renderizarTablero();
    cerrarDrawer();
  } catch (err) {
    mostrarToast(`Error: ${err.message}`, 'error');
  } finally {
    btnGuardar.disabled = false;
    btnGuardar.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z"/>
        <polyline points="17 21 17 13 7 13 7 21"/>
        <polyline points="7 3 7 8 15 8"/>
      </svg>
      Guardar`;
  }
}

/**
 * Elimina la tarea actualmente abierta en el drawer.
 */
async function eliminarTareaActual() {
  const id = document.getElementById('campoId').value;
  if (!id) return;

  const confirmacion = confirm(`¿Eliminar esta tarea? Esta acción no se puede deshacer.`);
  if (!confirmacion) return;

  const btnEliminar = document.getElementById('btnEliminarTarea');
  btnEliminar.disabled = true;

  try {
    await eliminarTareaEnServidor(id);
    estado.tareas = estado.tareas.filter(t => t.ID !== id);
    guardarCache();
    renderizarTablero();
    cerrarDrawer();
    mostrarToast('Tarea eliminada', 'aviso');
  } catch (err) {
    mostrarToast(`Error al eliminar: ${err.message}`, 'error');
    btnEliminar.disabled = false;
  }
}


// ============================================================
// SECCIÓN 8: FUNCIONES DE UI — PANEL DE ETIQUETAS
// ============================================================

/** Abre el panel de configuración de etiquetas */
function abrirPanelEtiquetas() {
  renderizarEtiquetasConfig();
  document.getElementById('panelEtiquetas').classList.add('abierto');
  document.getElementById('panelEtiquetas').setAttribute('aria-hidden', 'false');
  document.getElementById('overlayEtiquetas').classList.add('activo');
  document.body.style.overflow = 'hidden';
  // Actualizar preview inicial
  actualizarPreviewEtiqueta();
}

/** Cierra el panel de configuración de etiquetas */
function cerrarPanelEtiquetas() {
  document.getElementById('panelEtiquetas').classList.remove('abierto');
  document.getElementById('panelEtiquetas').setAttribute('aria-hidden', 'true');
  document.getElementById('overlayEtiquetas').classList.remove('activo');
  document.body.style.overflow = '';
}

/** Renderiza la lista de etiquetas existentes en el panel de config */
function renderizarEtiquetasConfig() {
  const lista = document.getElementById('listaEtiquetasConfig');
  lista.innerHTML = '';

  if (estado.etiquetas.length === 0) {
    // El CSS ::after mostrará el mensaje vacío
    return;
  }

  estado.etiquetas.forEach(etiqueta => {
    const item = document.createElement('div');
    item.className = 'etiqueta-config-item';
    item.setAttribute('role', 'listitem');

    const muestra = document.createElement('div');
    muestra.className = 'etiqueta-config-muestra';
    muestra.style.backgroundColor = etiqueta.color;

    const nombre = document.createElement('span');
    nombre.className = 'etiqueta-config-nombre';
    nombre.textContent = etiqueta.nombre;

    const btnEliminar = document.createElement('button');
    btnEliminar.className = 'etiqueta-config-eliminar';
    btnEliminar.innerHTML = '×';
    btnEliminar.setAttribute('aria-label', `Eliminar etiqueta: ${etiqueta.nombre}`);
    btnEliminar.title = 'Eliminar etiqueta';

    btnEliminar.addEventListener('click', () => {
      if (confirm(`¿Eliminar la etiqueta "${etiqueta.nombre}"?`)) {
        eliminarEtiqueta(etiqueta.id);
        renderizarEtiquetasConfig();
        renderizarTablero(); // Actualizar tarjetas que tenían esta etiqueta
        mostrarToast(`Etiqueta "${etiqueta.nombre}" eliminada`, 'aviso');
      }
    });

    item.appendChild(muestra);
    item.appendChild(nombre);
    item.appendChild(btnEliminar);
    lista.appendChild(item);
  });
}

/** Actualiza el chip de preview al cambiar nombre/color en el formulario */
function actualizarPreviewEtiqueta() {
  const nombre = document.getElementById('inputNombreEtiqueta').value.trim() || 'Vista previa';
  const color  = document.getElementById('inputColorEtiqueta').value;
  const chip   = document.getElementById('chipPreview');
  if (!chip) return;

  chip.textContent = nombre;
  chip.style.backgroundColor = hexaAArgb(color, 0.2);
  chip.style.color            = color;
  chip.style.borderColor      = hexaAArgb(color, 0.4);
  chip.style.border           = '1px solid';
}


// ============================================================
// SECCIÓN 9: FUNCIONES DE UI — UTILIDADES
// ============================================================

/**
 * Muestra un toast de notificación.
 * @param {string} mensaje - Texto a mostrar
 * @param {string} tipo    - 'exito' | 'error' | 'aviso' | 'info'
 */
function mostrarToast(mensaje, tipo = 'info') {
  const contenedor = document.getElementById('contenedorToast');

  const toast = document.createElement('div');
  toast.className = `toast toast--${tipo}`;
  toast.textContent = mensaje;

  contenedor.appendChild(toast);

  // Auto-remover después de 3 segundos
  setTimeout(() => {
    toast.classList.add('saliendo');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

/**
 * Actualiza el indicador visual de estado de conexión.
 * @param {string} estado - 'online' | 'offline' | 'sincronizando'
 */
function actualizarIndicadorConexion(nuevoEstado) {
  const indicador = document.getElementById('indicadorConexion');
  const iconoSync = document.getElementById('iconoSync');
  const btnSync   = document.getElementById('btnSincronizar');

  indicador.className = `indicador-conexion ${nuevoEstado}`;

  if (nuevoEstado === 'sincronizando') {
    btnSync.classList.add('girando');
    indicador.title = 'Sincronizando...';
  } else {
    btnSync.classList.remove('girando');
    indicador.title = nuevoEstado === 'online' ? 'Sincronizado' : 'Sin conexión — mostrando caché';
  }
}

/** Muestra el banner de advertencia "offline" bajo el header */
function mostrarBannerOffline() {
  if (document.getElementById('bannerOffline')) return;
  const banner = document.createElement('div');
  banner.id = 'bannerOffline';
  banner.className = 'banner-offline';
  banner.textContent = 'Sin conexión al servidor — mostrando datos en caché';
  document.querySelector('.encabezado').insertAdjacentElement('afterend', banner);
}

/** Oculta el banner offline */
function ocultarBannerOffline() {
  const banner = document.getElementById('bannerOffline');
  if (banner) banner.remove();
}

/**
 * Convierte hex a rgba con opacidad.
 * @param {string} hex   - Color en formato #RRGGBB
 * @param {number} alpha - Opacidad 0-1
 * @returns {string} "rgba(r,g,b,a)"
 */
function hexaAArgb(hex, alpha) {
  const resultado = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!resultado) return `rgba(79,142,247,${alpha})`;
  const r = parseInt(resultado[1], 16);
  const g = parseInt(resultado[2], 16);
  const b = parseInt(resultado[3], 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

// Alias para compatibilidad interna
const hexaAArgbFn = hexaAArgb;
function hexaAArgbAlias(hex, alpha) { return hexaAArgb(hex, alpha); }

/**
 * Alias alternativo para la función de color (por nombres históricos en el código).
 */
function hexaAArgbColor(hex, a) { return hexaAArgb(hex, a); }

// Usamos un alias consistente en todo el código:
function hexaAArgbWrapper(hex, a) { return hexaAArgb(hex, a); }

// Nota: Hay dos llamadas en el código usando ambos nombres por legibilidad.
// Se unifican aquí para evitar confusiones:
const hexColor = hexaAArgb; // alias final

/**
 * Limpia un texto para usar como ID de HTML válido.
 * @param {string} texto
 * @returns {string}
 */
function limpiarIdHTML(texto) {
  return texto.replace(/[^a-zA-Z0-9-_]/g, '-');
}

/**
 * Escapa caracteres HTML para prevenir XSS.
 * @param {string} texto
 * @returns {string}
 */
function escapeHtml(texto) {
  const mapa = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
  return String(texto || '').replace(/[&<>"']/g, c => mapa[c]);
}

/**
 * Normaliza una fecha al formato "YYYY-MM-DD" para inputs type="date".
 * @param {string} fechaStr - Puede venir como "2025-01-15" o similar
 * @returns {string}
 */
function normalizarFechaInput(fechaStr) {
  if (!fechaStr || !fechaStr.trim()) return '';
  // Si ya está en formato correcto, devolverla
  if (/^\d{4}-\d{2}-\d{2}$/.test(fechaStr)) return fechaStr;
  // Intentar parsear
  try {
    const fecha = new Date(fechaStr);
    if (isNaN(fecha)) return '';
    return fecha.toISOString().split('T')[0];
  } catch (e) {
    return '';
  }
}

/**
 * Actualiza la fecha mostrada en el header.
 */
function actualizarFechaHeader() {
  const elemento = document.getElementById('fechaHoy');
  if (!elemento) return;
  const hoy = new Date();
  const opciones = { weekday: 'short', day: 'numeric', month: 'short' };
  elemento.textContent = hoy.toLocaleDateString('es-PE', opciones).toUpperCase();
}

/**
 * Toggle del tablero en vista móvil.
 */
function toggleTableroMovil() {
  const tablero = document.getElementById('tableroKanban');
  const btnTexto = document.getElementById('textoBtnTablero');
  const btn = document.getElementById('btnVerTablero');

  estado.tableroVisible = !estado.tableroVisible;
  tablero.classList.toggle('visible', estado.tableroVisible);
  btn.setAttribute('aria-expanded', estado.tableroVisible.toString());
  btnTexto.textContent = estado.tableroVisible ? 'Ocultar tablero' : 'Ver tablero';

  if (estado.tableroVisible) {
    tablero.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}


// ============================================================
// SECCIÓN 10: INICIALIZACIÓN
// ============================================================

/** Registra el Service Worker para funcionalidad PWA offline */
async function registrarServiceWorker() {
  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('./sw.js');
    } catch (e) {
      // No bloquear la app si el SW falla
    }
  }
}

/** Configura todos los event listeners de la interfaz */
function configurarEventListeners() {

  // ── QUICK CAPTURE ────────────────────────────────────────
  const btnAgregar   = document.getElementById('btnAgregar');
  const inputCaptura = document.getElementById('inputCaptura');

  btnAgregar.addEventListener('click', agregarTareaRapida);

  inputCaptura.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter') await agregarTareaRapida();
  });

  // ── BOTÓN VER TABLERO (móvil) ───────────────────────────
  document.getElementById('btnVerTablero')
    .addEventListener('click', toggleTableroMovil);

  // ── SINCRONIZAR ─────────────────────────────────────────
  document.getElementById('btnSincronizar')
    .addEventListener('click', () => sincronizarEnBackground());

  // ── FILTRO POR ETIQUETA ─────────────────────────────────
  document.getElementById('filtroEtiqueta')
    .addEventListener('change', (e) => {
      estado.filtroEtiqueta = e.target.value;
      renderizarTablero();
    });

  // ── CONFIG DE ETIQUETAS ──────────────────────────────────
  document.getElementById('btnConfigEtiquetas')
    .addEventListener('click', abrirPanelEtiquetas);

  document.getElementById('btnCerrarEtiquetas')
    .addEventListener('click', cerrarPanelEtiquetas);

  document.getElementById('overlayEtiquetas')
    .addEventListener('click', cerrarPanelEtiquetas);

  // Preview en tiempo real al editar nueva etiqueta
  document.getElementById('inputNombreEtiqueta')
    .addEventListener('input', actualizarPreviewEtiqueta);
  document.getElementById('inputColorEtiqueta')
    .addEventListener('input', actualizarPreviewEtiqueta);

  // Crear nueva etiqueta
  document.getElementById('btnCrearEtiqueta')
    .addEventListener('click', () => {
      const nombre = document.getElementById('inputNombreEtiqueta').value.trim();
      const color  = document.getElementById('inputColorEtiqueta').value;
      if (!nombre) {
        mostrarToast('Escribe un nombre para la etiqueta', 'error');
        document.getElementById('inputNombreEtiqueta').focus();
        return;
      }
      if (estado.etiquetas.some(e => e.nombre.toLowerCase() === nombre.toLowerCase())) {
        mostrarToast('Ya existe una etiqueta con ese nombre', 'error');
        return;
      }
      agregarEtiqueta(nombre, color);
      renderizarEtiquetasConfig();
      document.getElementById('inputNombreEtiqueta').value = '';
      mostrarToast(`Etiqueta "${nombre}" creada`, 'exito');
      actualizarPreviewEtiqueta();
    });

  // Enter en campo nombre de etiqueta
  document.getElementById('inputNombreEtiqueta')
    .addEventListener('keydown', (e) => {
      if (e.key === 'Enter') document.getElementById('btnCrearEtiqueta').click();
    });

  // ── DRAWER DE TAREA ──────────────────────────────────────
  document.getElementById('btnCerrarDrawer')
    .addEventListener('click', cerrarDrawer);

  document.getElementById('btnCancelarDrawer')
    .addEventListener('click', cerrarDrawer);

  document.getElementById('overlayDrawer')
    .addEventListener('click', cerrarDrawer);

  document.getElementById('btnGuardarTarea')
    .addEventListener('click', guardarTarea);

  document.getElementById('btnEliminarTarea')
    .addEventListener('click', eliminarTareaActual);

  // Guardar con Ctrl+Enter en el drawer
  document.getElementById('drawerCuerpo')
    .addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) guardarTarea();
    });

  // ── CHECKLIST ────────────────────────────────────────────
  document.getElementById('btnAgregarItem')
    .addEventListener('click', agregarItemChecklist);

  document.getElementById('inputNuevoItem')
    .addEventListener('keydown', (e) => {
      if (e.key === 'Enter') agregarItemChecklist();
    });

  // ── TECLADO GLOBAL ───────────────────────────────────────
  document.addEventListener('keydown', (e) => {
    // Cerrar panels con Escape
    if (e.key === 'Escape') {
      if (document.getElementById('drawerTarea').classList.contains('abierto')) cerrarDrawer();
      if (document.getElementById('panelEtiquetas').classList.contains('abierto')) cerrarPanelEtiquetas();
    }
  });
}

/**
 * Maneja la captura rápida: crea una tarea solo con título en Inbox.
 */
async function agregarTareaRapida() {
  const input  = document.getElementById('inputCaptura');
  const titulo = input.value.trim();
  if (!titulo) {
    input.focus();
    return;
  }

  const btnAgregar = document.getElementById('btnAgregar');
  btnAgregar.disabled = true;

  const datosTarea = {
    Titulo:    titulo,
    Estado:    'Inbox',
    Prioridad: 'Media',
    Etiquetas: '[]',
    Checklist: '[]',
    Notas:     '',
    FechaInicio: '',
    FechaVencimiento: '',
  };

  try {
    const resultado = await crearTareaEnServidor(datosTarea);
    datosTarea.ID = resultado.id;
    estado.tareas.push(datosTarea);
    guardarCache();
    renderizarTablero();
    input.value = '';
    mostrarToast(`"${titulo}" agregado al Inbox`, 'exito');

    // En móvil: mostrar el tablero automáticamente para ver la tarea creada
    if (window.innerWidth < 1024 && !estado.tableroVisible) {
      toggleTableroMovil();
    }
  } catch (err) {
    mostrarToast(`Error al crear tarea: ${err.message}`, 'error');
  } finally {
    btnAgregar.disabled = false;
    input.focus();
  }
}

/**
 * Agrega un nuevo ítem a la checklist visible en el drawer.
 */
function agregarItemChecklist() {
  const input = document.getElementById('inputNuevoItem');
  const texto = input.value.trim();
  if (!texto) {
    input.focus();
    return;
  }

  const lista = document.getElementById('listaChecklist');
  const nuevoItem = crearItemChecklist(texto, false, lista.children.length);
  lista.appendChild(nuevoItem);
  input.value = '';
  input.focus();
  actualizarProgresoChecklist();
}

/**
 * Oculta el overlay de carga inicial con animación.
 */
function ocultarCargaInicial() {
  const overlay = document.getElementById('overlayInicial');
  if (!overlay) return;
  overlay.classList.add('ocultando');
  setTimeout(() => overlay.remove(), 500);
}

/**
 * Punto de entrada principal — se ejecuta al cargar el DOM.
 */
async function inicializar() {
  // 1. Actualizar fecha en header
  actualizarFechaHeader();

  // 2. Cargar etiquetas de localStorage
  cargarEtiquetas();
  actualizarFiltroEtiquetas();

  // 3. Cargar caché de tareas y renderizar instantáneamente
  const teniaCaché = cargarCache();

  // Pequeña pausa para que se vea la animación de carga
  await new Promise(resolve => setTimeout(resolve, 800));

  if (teniaCaché) {
    renderizarTablero();
  }
  ocultarCargaInicial();

  // 4. Configurar todos los listeners
  configurarEventListeners();

  // 5. Sincronizar con el servidor en background
  sincronizarEnBackground();

  // 6. Registrar Service Worker (PWA)
  registrarServiceWorker();

  // 7. En desktop: tablero siempre visible. En móvil: oculto inicialmente.
  if (window.innerWidth >= 1024) {
    document.getElementById('tableroKanban').style.display = '';
    estado.tableroVisible = true;
  }
}

// Esperar a que el DOM esté listo
document.addEventListener('DOMContentLoaded', inicializar);


/* ============================================================
   GUÍA DE CONFIGURACIÓN COMPLETA
   ============================================================

   PASO 1 — TOKEN SECRETO
   ─────────────────────────────────────────────────────────────
   En este archivo (app.js), línea ~12:
     const SECRET_TOKEN = 'mi-token-secreto-cambiar-aqui';
   En Code.gs (Google Apps Script), línea ~12:
     const SECRET_TOKEN = 'mi-token-secreto-cambiar-aqui';
   → Cambia ambos por la MISMA cadena secreta personalizada.
   Usa algo como: "K3n4#xZ8!mQpL2r9Wv" (sin espacios, 12+ caracteres).


   PASO 2 — CONFIGURAR EL GOOGLE APPS SCRIPT
   ─────────────────────────────────────────────────────────────
   a) Abre Google Sheets en tu cuenta.
   b) Menú: Extensiones → Apps Script.
   c) Borra cualquier contenido existente y pega TODO el contenido de Code.gs.
   d) Cambia SECRET_TOKEN en el GAS.
   e) Menú: Implementar → Nueva implementación.
   f) Configuración:
        - Tipo: Aplicación web
        - Ejecutar como: Yo mismo
        - Quién tiene acceso: Cualquier persona
   g) Haz clic en "Implementar".
   h) Copia la URL que aparece (termina en /exec).
   ⚠️ Cada vez que modifiques el código del GAS, crea una
      NUEVA implementación para que los cambios tomen efecto.


   PASO 3 — PEGAR LA URL EN APP.JS
   ─────────────────────────────────────────────────────────────
   En este archivo (app.js), línea ~17:
     const API_URL = 'https://script.google.com/macros/s/TU_DEPLOYMENT_ID_AQUI/exec';
   → Reemplaza la URL entera por la que copiaste en el Paso 2.


   PASO 4 — SUBIR A GITHUB Y ACTIVAR GITHUB PAGES
   ─────────────────────────────────────────────────────────────
   a) Crea un repositorio nuevo en GitHub (puede ser privado o público).
   b) Sube los archivos: index.html, styles.css, app.js, manifest.json, sw.js
      (y la carpeta icons/ con los íconos de la PWA).
   c) En el repositorio: Settings → Pages.
   d) En "Source", selecciona: Deploy from a branch → main → / (root).
   e) Haz clic en Save.
   f) En ~1-2 minutos, tu app estará en:
      https://TU_USUARIO.github.io/NOMBRE_DEL_REPO/
   g) En Chrome/Android: abre esa URL y usa "Agregar a pantalla de inicio"
      para instalarla como PWA nativa.


   SOLUCIÓN DE PROBLEMAS COMUNES
   ─────────────────────────────────────────────────────────────
   Error "No autorizado":
     → El SECRET_TOKEN no coincide entre app.js y Code.gs.

   "Tarea no encontrada" al actualizar:
     → La tarea fue eliminada directamente en Sheets. Recarga la app.

   Datos no se actualizan:
     → El GAS puede tardar 10-30s. Usa el botón de sincronizar (↺).

   La app no carga offline:
     → El Service Worker (sw.js) necesita estar correctamente configurado
       y el sitio debe haberse visitado al menos una vez con conexión.

   ============================================================ */
