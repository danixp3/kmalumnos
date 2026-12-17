// ─── RESERVAS (AGENDA) ─────────────────────────────────────────────────────
// UI de la agenda de reservas (modelo v1 "solicitudes de práctica" del Bloque 2
// SaaS): lista filtrable por estado, alta/edición con un único modal y cambios
// de estado (confirmar/cancelar/marcar realizada) por botones en cada fila.
// Todo pasa por los IPC ya existentes (window.api.get/add/update/setEstado/
// deleteReserva) — la capa de datos y la sincronización ya están hechas.

// ─── RESERVAS ────────────────────────────────────────────────────────────────
async function loadReservas() {
  reservasCache = await window.api.getReservas(getSucursalActual());
  renderReservasLista();
}

function llenarSelectAlumnosReserva(selectedId) {
  const sel = document.getElementById('res-alumno');
  if (!sel) return;
  sel.innerHTML = '<option value="">— Selecciona un alumno —</option>' +
    opcionesAlumnosHTML(alumnosCache);
  sel.value = (selectedId !== undefined && selectedId !== null) ? String(selectedId) : '';
}

function llenarSelectVehiculosReserva(selectedId) {
  const sel = document.getElementById('res-vehiculo');
  if (!sel) return;
  sel.innerHTML = '<option value="">— Sin asignar —</option>' +
    // Los coches retirados no se ofrecen (salvo el que ya tenga la reserva)
    vehiculosCache.filter(v => v.activo !== false || String(v.id) === String(selectedId)).map(v => `<option value="${v.id}">${esc(v.nombre)}${v.matricula ? ' (' + esc(v.matricula) + ')' : ''}</option>`).join('');
  sel.value = (selectedId !== undefined && selectedId !== null) ? String(selectedId) : '';
}

// Pastilla de color por estado: solicitada=ámbar (espera acción), confirmada=verde,
// realizada=azul/gris (ya pasó), cancelada=rojo. Mismo patrón que tagPermiso/badges.
const RESERVA_ESTADO_LABEL = { solicitada: 'Solicitada', confirmada: 'Confirmada', realizada: 'Realizada', cancelada: 'Cancelada' };

function tagEstadoReserva(estado) {
  const cls = `badge-reserva-${estado}`;
  const label = RESERVA_ESTADO_LABEL[estado] || estado;
  return `<span class="${cls}">${esc(label)}</span>`;
}

function renderReservasLista() {
  const tbody = document.querySelector('#tabla-reservas tbody');
  if (!tbody) return;
  const filtro = document.getElementById('f-reservas-estado')?.value || '';
  const filtradas = filtro ? reservasCache.filter(r => r.estado === filtro) : reservasCache;

  if (!reservasCache.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty">No hay reservas registradas</td></tr>';
    return;
  }
  if (!filtradas.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty">Ninguna reserva coincide con el filtro</td></tr>';
    return;
  }

  tbody.innerHTML = filtradas.map(r => {
    const fechaHora = `${fmtFecha(r.fecha)}${r.hora_inicio ? ' · ' + r.hora_inicio : ''}`;
    const filaClase = r.estado === 'solicitada' ? ' style="background:var(--warn-light)"' : '';
    let acciones = '';
    if (r.estado === 'solicitada') {
      acciones += `<button class="btn btn-sm" style="background:var(--success-light);color:var(--success-fg)" onclick="confirmarReserva(${r.id})">Confirmar</button>
        <button class="btn btn-sm" style="background:var(--danger-light);color:var(--danger-fg)" onclick="cancelarReserva(${r.id})">Cancelar</button>`;
    } else if (r.estado === 'confirmada') {
      acciones += `<button class="btn btn-sm" style="background:var(--info-bg);color:var(--info-fg)" onclick="marcarRealizadaReserva(${r.id})">Marcar realizada</button>
        <button class="btn btn-sm" style="background:var(--danger-light);color:var(--danger-fg)" onclick="cancelarReserva(${r.id})">Cancelar</button>`;
    }
    if (r.alumno_id && !['cancelada','realizada'].includes(r.estado)) acciones += `<button class="btn btn-outline btn-sm" onclick="abrirRutas(${r.alumno_id},${r.id})">Ruta</button>`;
    acciones += `<button class="btn btn-warn btn-sm" onclick="abrirEditarReserva(${r.id})"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg> Editar</button>
      <button class="btn btn-danger btn-sm" onclick="borrarReserva(${r.id})"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg> Borrar</button>`;

    return `<tr${filaClase}>
      <td>${esc(fechaHora)}</td>
      <td>${r.alumno_nombre ? esc(r.alumno_nombre) : '<span style="color:var(--placeholder)">—</span>'}</td>
      <td>${r.profesor_nombre ? esc(r.profesor_nombre) : '<span style="color:var(--placeholder)">Sin asignar</span>'}</td>
      <td>${r.vehiculo_nombre ? esc(r.vehiculo_nombre) : '<span style="color:var(--placeholder)">Sin asignar</span>'}</td>
      <td>${r.duracion_min ? r.duracion_min + ' min' : ''}</td>
      <td>${tagEstadoReserva(r.estado)}</td>
      <td>${acciones}</td>
    </tr>`;
  }).join('');
}

// Recalcula y pinta la duración a partir de "Nº de prácticas" × minutos por
// clase (ajuste de Ajustes, getDuracionClaseMin() en renderer/ajustes.js).
function actualizarDuracionReserva() {
  const n = Math.max(1, parseInt(document.getElementById('res-npracticas').value) || 1);
  const minutosClase = getDuracionClaseMin();
  const totalMin = n * minutosClase;
  const horas = Math.floor(totalMin / 60);
  const restoMin = totalMin % 60;
  const partes = [];
  if (horas) partes.push(`${horas} h`);
  if (restoMin || !horas) partes.push(`${restoMin} min`);
  const info = document.getElementById('res-duracion-info');
  if (info) info.textContent = `Duración: ${totalMin} min (${partes.join(' ')})`;
}

async function abrirNuevaReserva() {
  document.getElementById('modal-reserva-titulo').textContent = 'Nueva reserva';
  document.getElementById('res-id').value = '';
  document.getElementById('res-fecha').value = '';
  document.getElementById('res-hora').value = '';
  document.getElementById('res-npracticas').value = 1;
  document.getElementById('res-nota').value = '';
  actualizarDuracionReserva();
  alumnosCache = await window.api.getAlumnos(getSucursalActual());
  vehiculosCache = await window.api.getVehiculos(getSucursalActual());
  llenarSelectAlumnosReserva(null);
  llenarSelectVehiculosReserva(null);
  await llenarSelectProfesores('res-profesor', null);
  hideToast('reserva-alert');
  openModal('modal-reserva');
}

async function abrirEditarReserva(id) {
  const r = reservasCache.find(x => x.id === id);
  if (!r) return;
  document.getElementById('modal-reserva-titulo').textContent = 'Editar reserva';
  document.getElementById('res-id').value = r.id;
  document.getElementById('res-fecha').value = r.fecha || '';
  document.getElementById('res-hora').value = r.hora_inicio || '';
  document.getElementById('res-npracticas').value = r.n_practicas || 1;
  document.getElementById('res-nota').value = r.nota || '';
  actualizarDuracionReserva();
  alumnosCache = await window.api.getAlumnos(getSucursalActual());
  vehiculosCache = await window.api.getVehiculos(getSucursalActual());
  llenarSelectAlumnosReserva(r.alumno_id);
  llenarSelectVehiculosReserva(r.vehiculo_id);
  await llenarSelectProfesores('res-profesor', r.profesor_id);
  hideToast('reserva-alert');
  openModal('modal-reserva');
}

async function guardarReserva() {
  const id = document.getElementById('res-id').value;
  const alumno_id = document.getElementById('res-alumno').value || null;
  const profesor_id = document.getElementById('res-profesor').value || null;
  const vehiculo_id = document.getElementById('res-vehiculo').value || null;
  const fecha = document.getElementById('res-fecha').value;
  const hora_inicio = document.getElementById('res-hora').value || null;
  const n_practicas = Math.max(1, parseInt(document.getElementById('res-npracticas').value) || 1);
  const duracion_min = n_practicas * getDuracionClaseMin();
  const nota = document.getElementById('res-nota').value.trim();

  if (!alumno_id || !fecha) {
    showToast('reserva-alert', 'Selecciona un alumno e introduce la fecha.', 'err');
    return;
  }

  if (id) {
    await window.api.updateReserva(parseInt(id), { alumno_id, profesor_id, vehiculo_id, fecha, hora_inicio, duracion_min, n_practicas, nota });
  } else {
    // Reserva creada directamente desde la app: la autoescuela ya la está
    // concertando ella misma, así que arranca 'confirmada' (no 'solicitada',
    // que es el estado de las peticiones que llegan desde fuera, p. ej. la
    // futura web del alumno). origen='desktop' identifica su procedencia.
    await window.api.addReserva({ alumno_id, profesor_id, vehiculo_id, fecha, hora_inicio, duracion_min, n_practicas, estado: 'confirmada', origen: 'desktop', nota, sucursal_id: getSucursalActual() });
  }
  closeModal('modal-reserva');
  loadReservas();
}

async function confirmarReserva(id) {
  await window.api.setEstadoReserva(id, 'confirmada');
  loadReservas();
}

async function cancelarReserva(id) {
  const r = reservasCache.find(x => x.id === id);
  let mensaje = '¿Cancelar esta reserva?';

  // Aviso informativo de política de cancelación (Ajustes → Plazo mínimo de
  // cancelación). No cambia la lógica: solo el texto del confirm.
  if (r && r.fecha && typeof getCancelPlazoHoras === 'function') {
    const fechaHora = r.hora_inicio ? `${r.fecha}T${r.hora_inicio}` : `${r.fecha}T00:00`;
    const msClase = new Date(fechaHora).getTime();
    if (!isNaN(msClase)) {
      const horasRestantes = (msClase - Date.now()) / 3600000;
      if (horasRestantes < getCancelPlazoHoras()) {
        mensaje = 'Vas a cancelar fuera de plazo.';
        if (typeof getCancelDevolucion === 'function' && !getCancelDevolucion()) {
          mensaje += ' No procede devolución.';
        }
        mensaje += ' ¿Cancelar esta reserva?';
      }
    }
  }

  if (!await confirmar(mensaje, { peligro: true, textoAceptar: 'Cancelar reserva' })) return;
  await window.api.setEstadoReserva(id, 'cancelada');
  loadReservas();
}

async function marcarRealizadaReserva(id) {
  const r = reservasCache.find(x => x.id === id);
  const res = await window.api.completarReserva(id);
  if (!res || !res.ok) {
    showToast('reservas-toast', (res && res.msg) || 'No se pudo completar la reserva.', 'err');
    return;
  }
  loadReservas();
  if (res.creadas > 0) {
    showToast('reservas-toast', `${res.creadas} práctica${res.creadas === 1 ? '' : 's'} añadida${res.creadas === 1 ? '' : 's'} al alumno.`, 'ok');
  }

  // Integración ligera con bonos: si el alumno tiene saldo, ofrece consumir
  // 1 clase del bono. No bloquea ni deshace el flujo si algo falla, la
  // reserva ya quedó marcada realizada arriba.
  try {
    if (r && r.alumno_id) {
      const saldo = await window.api.getSaldoBonosAlumno(r.alumno_id);
      // Se consumen tantas clases como se han dado (una reserva puede ser de 2 o 3), no siempre 1
      const nClases = Math.max(1, res.creadas || 1);
      if (saldo > 0 && await confirmar(`El alumno tiene bonos con saldo. ¿Consumir ${nClases === 1 ? '1 clase' : nClases + ' clases'} del bono?`)) {
        const bonos = await window.api.getBonosAlumno(r.alumno_id);
        const bono = bonos.find(b => b.estado === 'activo' && b.saldo > 0 && !b.caducado);
        if (bono) {
          const gastar = Math.min(nClases, bono.saldo);
          const consumo = await window.api.consumirBono(bono.id, gastar);
          if (consumo && consumo.ok) {
            showToast('reservas-toast', `${gastar === 1 ? 'Clase consumida' : gastar + ' clases consumidas'} del bono. Saldo restante: ${consumo.saldo}.`, 'ok');
          }
        }
      }
    }
  } catch (e) {}
}

async function borrarReserva(id) {
  if (!await confirmar('¿Borrar esta reserva?', { peligro: true, textoAceptar: 'Borrar' })) return;
  await window.api.deleteReserva(id);
  loadReservas();
}
