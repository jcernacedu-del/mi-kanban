// ============================================================
// CÓDIGO GOOGLE APPS SCRIPT — API REST para Kanban Planner
// Archivo: Code.gs — Pegar completo en el editor de GAS
// ============================================================

// ⚠️ PASO 1: Cambia este token por uno personalizado y secreto.
//    Usa una cadena larga y aleatoria (ej: genera con password manager).
//    Debe coincidir EXACTAMENTE con SECRET_TOKEN en app.js.
const SECRET_TOKEN = 'mi-token-secreto-cambiar-aqui';

// Nombre de la hoja de cálculo donde se guardarán las tareas
const NOMBRE_HOJA = 'Tareas';

// Columnas exactas (en orden) — no modificar
const COLUMNAS = [
  'ID', 'Titulo', 'Estado', 'Prioridad',
  'FechaInicio', 'FechaVencimiento', 'Etiquetas', 'Notas', 'Checklist'
];

// ============================================================
// FUNCIONES AUXILIARES
// ============================================================

/**
 * Crea una respuesta JSON compatible con CORS para el cliente web.
 * GAS no soporta headers personalizados en requests, por eso
 * el token viaja como parámetro en body/URL en lugar de X-Auth-Token.
 */
function respuestaJson(datos) {
  const salida = ContentService.createTextOutput(JSON.stringify(datos));
  salida.setMimeType(ContentService.MimeType.JSON);
  return salida;
}

/**
 * Valida el token secreto contra la constante definida arriba.
 * Retorna true si el token es válido.
 */
function validarToken(tokenRecibido) {
  return tokenRecibido === SECRET_TOKEN;
}

/**
 * Obtiene (o crea si no existe) la hoja "Tareas" del spreadsheet.
 * Si la hoja es nueva, inserta la fila de encabezados.
 */
function obtenerHoja() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let hoja = ss.getSheetByName(NOMBRE_HOJA);
  if (!hoja) {
    hoja = ss.insertSheet(NOMBRE_HOJA);
    hoja.appendRow(COLUMNAS);
    // Formato de encabezados: negrita y fondo oscuro
    const rango = hoja.getRange(1, 1, 1, COLUMNAS.length);
    rango.setFontWeight('bold');
    rango.setBackground('#1a1a2e');
    rango.setFontColor('#ffffff');
    hoja.setFrozenRows(1);
  }
  return hoja;
}

/**
 * Lee todas las tareas y las convierte a un array de objetos JS.
 */
function leerTodasLasTareas() {
  const hoja = obtenerHoja();
  const datos = hoja.getDataRange().getValues();
  if (datos.length <= 1) return []; // solo encabezados o vacío

  const encabezados = datos[0];
  return datos.slice(1).map(fila => {
    const tarea = {};
    encabezados.forEach((col, i) => {
      tarea[col] = fila[i] !== undefined && fila[i] !== null
        ? String(fila[i])
        : '';
    });
    return tarea;
  });
}

/**
 * Busca la fila de una tarea por su ID.
 * Retorna el número de fila (base 1) o -1 si no se encuentra.
 */
function buscarFilaPorId(hoja, id) {
  const datos = hoja.getDataRange().getValues();
  for (let i = 1; i < datos.length; i++) {
    if (String(datos[i][0]) === String(id)) {
      return i + 1; // +1 porque getValues() es base 0, pero Sheets es base 1
    }
  }
  return -1;
}

/**
 * Valida que los campos Etiquetas y Checklist sean JSON válido.
 * Retorna { valido: bool, mensaje: string }
 */
function validarCamposJson(cuerpo) {
  if (cuerpo.Etiquetas !== undefined && cuerpo.Etiquetas !== '') {
    try {
      const parsed = JSON.parse(cuerpo.Etiquetas);
      if (!Array.isArray(parsed)) {
        return { valido: false, mensaje: 'Etiquetas debe ser un JSON array. Ej: ["ARPL","Tesis"]' };
      }
    } catch (e) {
      return { valido: false, mensaje: 'El campo Etiquetas no es JSON válido. Ej: ["ARPL","Tesis"]' };
    }
  }
  if (cuerpo.Checklist !== undefined && cuerpo.Checklist !== '') {
    try {
      const parsed = JSON.parse(cuerpo.Checklist);
      if (!Array.isArray(parsed)) {
        return { valido: false, mensaje: 'Checklist debe ser un JSON array de objetos. Ej: [{"item":"Revisar","done":false}]' };
      }
    } catch (e) {
      return { valido: false, mensaje: 'El campo Checklist no es JSON válido. Ej: [{"item":"Revisar","done":false}]' };
    }
  }
  return { valido: true, mensaje: '' };
}

// ============================================================
// MANEJADOR GET — Leer tareas
// ============================================================

function doGet(e) {
  const token = e.parameter.token || '';
  if (!validarToken(token)) {
    return respuestaJson({ error: 'No autorizado', codigo: 403 });
  }

  const accion = e.parameter.accion || 'listar';

  if (accion === 'listar') {
    try {
      const tareas = leerTodasLasTareas();
      return respuestaJson({ ok: true, tareas: tareas });
    } catch (err) {
      return respuestaJson({ error: 'Error al leer tareas: ' + err.message });
    }
  }

  return respuestaJson({ error: 'Acción GET no reconocida: ' + accion });
}

// ============================================================
// MANEJADOR POST — Crear, Actualizar, Eliminar
// ============================================================

function doPost(e) {
  let cuerpo;
  try {
    cuerpo = JSON.parse(e.postData.contents);
  } catch (err) {
    return respuestaJson({ error: 'Cuerpo de solicitud inválido — se esperaba JSON.' });
  }

  // Validar token (viene en el body para POST)
  if (!validarToken(cuerpo.token)) {
    return respuestaJson({ error: 'No autorizado', codigo: 403 });
  }

  const accion = cuerpo.accion;
  let hoja;
  try {
    hoja = obtenerHoja();
  } catch (err) {
    return respuestaJson({ error: 'Error al acceder al spreadsheet: ' + err.message });
  }

  // ── CREAR TAREA ──────────────────────────────────────────
  if (accion === 'crear') {
    if (!cuerpo.Titulo || !cuerpo.Titulo.trim()) {
      return respuestaJson({ error: 'El campo Titulo es obligatorio.' });
    }
    const validacion = validarCamposJson(cuerpo);
    if (!validacion.valido) return respuestaJson({ error: validacion.mensaje });

    const id = 'T' + new Date().getTime();
    const nuevaFila = [
      id,
      cuerpo.Titulo.trim(),
      cuerpo.Estado      || 'Inbox',
      cuerpo.Prioridad   || 'Media',
      cuerpo.FechaInicio || '',
      cuerpo.FechaVencimiento || '',
      cuerpo.Etiquetas   || '[]',
      cuerpo.Notas       || '',
      cuerpo.Checklist   || '[]'
    ];
    try {
      hoja.appendRow(nuevaFila);
      return respuestaJson({ ok: true, id: id });
    } catch (err) {
      return respuestaJson({ error: 'Error al crear tarea: ' + err.message });
    }
  }

  // ── ACTUALIZAR TAREA ────────────────────────────────────
  if (accion === 'actualizar') {
    if (!cuerpo.ID) return respuestaJson({ error: 'El campo ID es obligatorio para actualizar.' });

    const validacion = validarCamposJson(cuerpo);
    if (!validacion.valido) return respuestaJson({ error: validacion.mensaje });

    const numFila = buscarFilaPorId(hoja, cuerpo.ID);
    if (numFila === -1) return respuestaJson({ error: 'Tarea con ID "' + cuerpo.ID + '" no encontrada.' });

    try {
      COLUMNAS.forEach((col, i) => {
        if (cuerpo[col] !== undefined) {
          hoja.getRange(numFila, i + 1).setValue(cuerpo[col]);
        }
      });
      return respuestaJson({ ok: true });
    } catch (err) {
      return respuestaJson({ error: 'Error al actualizar tarea: ' + err.message });
    }
  }

  // ── ELIMINAR TAREA ──────────────────────────────────────
  if (accion === 'eliminar') {
    if (!cuerpo.ID) return respuestaJson({ error: 'El campo ID es obligatorio para eliminar.' });

    const numFila = buscarFilaPorId(hoja, cuerpo.ID);
    if (numFila === -1) return respuestaJson({ error: 'Tarea con ID "' + cuerpo.ID + '" no encontrada.' });

    try {
      hoja.deleteRow(numFila);
      return respuestaJson({ ok: true });
    } catch (err) {
      return respuestaJson({ error: 'Error al eliminar tarea: ' + err.message });
    }
  }

  return respuestaJson({ error: 'Acción POST no reconocida: ' + accion });
}

// ============================================================
// GUÍA DE CONFIGURACIÓN DEL GAS
// ============================================================
//
// 1. Abre Google Sheets → Extensiones → Apps Script
// 2. Pega TODO este código, reemplazando cualquier contenido previo
// 3. Cambia SECRET_TOKEN en la línea ~12 por tu token personalizado
// 4. Menú: Implementar → Nueva implementación
//    - Tipo: Aplicación web
//    - Ejecutar como: Yo mismo
//    - Quién tiene acceso: Cualquier persona
// 5. Haz clic en "Implementar" y copia la URL que aparece
// 6. Pega esa URL en API_URL dentro de app.js
//
// ⚠️ Cada vez que modifiques el código GAS debes crear
//    una NUEVA implementación para que los cambios surtan efecto.
// ============================================================
