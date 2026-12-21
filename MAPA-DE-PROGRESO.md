# Mapa de progreso

Plan funcional de AulaMovil acordado el 21 de diciembre de 2026. Primer incremento publicado para el piloto en web v14 y Windows v1.42.0. [Rutas actuales](RUTAS.md) distingue lo desarrollado de lo publicado. Los números entre paréntesis remiten al cuestionario de diseño.

### Primer incremento del 21 de diciembre

- **Editor.** El PC y el móvil ofrecen propuestas editables por nombre para Ourense y Xinzo, selección manual y recuperación de los diseños de cada equipo. El PC comparte las calles. Los diseños nuevos del móvil y los contornos editables permanecen en el equipo de creación.
- **Seguimiento.** La práctica libre detecta zonas, mide avance, distingue repeticiones y revisa los tramos al terminar. El mapa acumula metros únicos, muestra porcentajes por zona, permite comparar alumnos y reconoce la parte común de versiones locales conservadas. La frecuencia recibida de otro dispositivo se mide por prácticas.
- **Recorridos anteriores.** El mapa móvil analiza los trazados guardados aquí cuando falta la medición de una zona posterior. El cálculo aproximado queda en este dispositivo. Ver RUTAS.md para el estado de publicación.
- **Pendientes.** Sincronizar ediciones y pasadas detalladas entre equipos, subdivisiones, prioridades, filtros de profesor y permiso, sugerencias de voz, corrección por calle, maniobras y planificación. Falta comprobar el GPS en iPhone físico y el intercambio con sesión real.

**Objetivo.** Al abrir la ficha de un alumno, el profesor podrá localizar las calles que tiene pendientes, las que apenas ha practicado y las más repetidas. Bastará con registrar el GPS de la clase. Las zonas organizarán la consulta, aunque el coche atraviese varias sin haber seleccionado ninguna.

## 1. Preparar el territorio (1–7, 37–38, 42–43, 46–47)

En **Rutas y mapas → Mapa de progreso → Editar mapa**, elegir localidad y rodear el territorio de interés. Empezar por Ourense, Xinzo de Limia y las carreteras que las unen. Admitir otras localidades. El trayecto tendrá un único registro por sesión y estadísticas urbanas e interurbanas separadas.

### Usar mis zonas actuales

El asistente mostrará todas las zonas de prácticas de Ajustes y los diseños GPS existentes. Para cada nombre se verá su estado, el mapa y la acción disponible.

| Situación | Qué mostrará la app | Qué podrá hacer el profesor |
|---|---|---|
| Ya tiene diseño GPS compatible | Calles guardadas y contorno cuando se conserve | Reutilizar, editar las calles o redibujar el límite |
| Nombre reconocible en la localidad | Borrador con calles y límites propuestos | Aceptar, ajustar o dibujar desde cero |
| Varias coincidencias, por ejemplo «Centro» | Alternativas situadas en el mapa | Elegir una o marcar la zona a mano |
| Nombre propio sin coincidencia, por ejemplo «Circuito 2» | Nombre conservado en «Por delimitar» | Dibujar, seleccionar calles sueltas o dejarlo para después |
| Etiqueta sin ubicación, por ejemplo «Noche» | Opción de conservarla solo como marca de práctica | Dejarla fuera del porcentaje o asociarla manualmente |

Si coinciden una etiqueta y un diseño, se propondrá vincularlos sin duplicar la zona. Se respetarán los cambios manuales al volver a abrir el asistente. Las antiguas marcas de «Zonas recorridas» seguirán disponibles. Por sí solas no acreditan el paso por ninguna calle.

### Crear y ajustar zonas

- Edición desde ordenador, móvil y tablet. Propuestas por barrios, divisiones naturales y vías principales, o reparto equilibrado por cantidad de calles. Se podrá empezar con un dibujo libre.
- Organizar ciudad, zonas y subzonas. Mover límites, unir, dividir, añadir o excluir superficies y tramos individuales. Revisar huecos y coincidencias antes de guardar. Personalizar nombre y color y poder deshacer.
- Elegir categorías de vía. Marcar calles normales, importantes, imprescindibles y habituales de examen. Estas marcas servirán para filtrar y planificar. El porcentaje principal se calculará por distancia.
- Compartir el mapa base, con exclusiones por permiso y zonas asignables a cada alumno. La selección de un objetivo de clase nunca limitará el registro.
- Al editar, mostrar cómo cambiará el total y conservar el avance de los tramos que sigan siendo válidos. Una misma calle puede pertenecer a varias zonas. En el total del territorio cada metro contará una sola vez.

## 2. Qué cuenta para el alumno (8–20, 27, 39)

**Progreso principal = metros únicos recorridos y confirmados dentro del mapa seleccionado ÷ metros únicos incluidos en ese mapa.**

Ejemplo con un mapa de 10 km. Si la primera clase cubre 3 km distintos, el progreso alcanza el 30 %. Si en la siguiente se repiten esos 3 km y se descubre 1 km, sube al 40 %. Repetir todo el recorrido al día siguiente mantiene el 40 % y aumenta las visitas.

- Contar solo la parte recorrida de cada calle, incluidos los pasos por los cruces. Atravesar una avenida perpendicularmente no completa la avenida. Una calle estará completa cuando se hayan recorrido todos sus tramos incluidos, aunque se hayan hecho en días distintos. Reservar el 100 % para cuando no quede ninguno pendiente.
- Recorrer un tramo en cualquier sentido bastará para cubrirlo. Medir aparte los sentidos permitidos, los giros permitidos en cada cruce y las combinaciones de entrada y salida de cada rotonda. Cada categoría tendrá su propio porcentaje. Un giro pendiente no impedirá completar las calles.
- Contar pasadas y prácticas distintas por separado. Cinco vueltas durante una clase darán cinco pasadas y una práctica. Una parada o varias lecturas del GPS en el mismo sitio no añadirán visitas.
- **El progreso no caduca por el paso del tiempo (20A).** La última visita y los avisos de repaso serán informativos. Cambiar el territorio o corregir una grabación sí puede modificar el porcentaje. Se respetarán los plazos de conservación de los registros.
- Mantener el progreso al cambiar de profesor y permitir filtrar por quién impartió cada clase (39C).
- Registrar el paso por incorporaciones, salidas, carriles de aceleración y desaceleración, intersecciones, STOP, ceda el paso, semáforos, pendientes, estacionamientos y cambios de sentido cuando se puedan identificar. La valoración de cómo se hizo la maniobra corresponderá al profesor.

### Señal dudosa, correcciones e historial

Los cortes estimados quedarán pendientes hasta que el profesor los confirme. Podrá añadir o quitar tramos y revisar el resultado. Si se elimina una visita, se conservará la cobertura demostrada en otras clases. La corrección del mapa no alterará el cuentakilómetros ni la firma.

Se analizarán automáticamente las grabaciones anteriores disponibles en cada dispositivo y se guardará el recorrido exterior disponible para futuras ampliaciones. El progreso actual excluirá las calles ajenas al territorio. Las sesiones antiguas incompletas solo aportarán lo que permitan acreditar. Se evitará sumar dos veces una sesión ya importada.

## 3. Consultar y dar clase (21–32, 40–41)

**Antes.** En la ficha se verá ciudad → zona → calle → cruce según el zoom. El profesor podrá comparar dos alumnos individualmente sobre el mismo territorio (40A). El acceso será exclusivo del profesorado, sin enlaces ni informes compartidos con alumnos (41A).

**En clase.** El registro empezará con el GPS. El mapa pintará el avance en directo y cambiará de zona en silencio. Se podrán elegir indicadores de zona actual, progreso local y general, kilómetros y calles nuevas y pendientes cercanas. Las sugerencias visuales y de voz se podrán activar por separado.

**Al terminar.** Mostrar el mapa de antes y después y un resumen de distancia nueva y repetida, calles y cruces nuevos, zonas visitadas y variación del porcentaje. Identificar las partes dudosas que queden por revisar.

| Consulta | Información disponible |
|---|---|
| Capas | Completado, frecuencia, antigüedad, solo pendientes, sentidos, cruces y rotondas, examen y práctica actual |
| Aspecto | Colores y umbrales de frecuencia personalizables. Límites, relleno semitransparente o zonas ocultas |
| Calle | Parte cubierta, metros pendientes, pasadas, prácticas distintas, sentidos y fechas de primera y última visita |
| Zona y ciudad | Porcentaje por metros, calles y tramos. Calles completas, parciales y pendientes. Km únicos y repetidos, tiempo, prácticas, frecuencia, cruces y maniobras pendientes |
| Evolución | Avance por práctica, calles descubiertas, lugares más y menos repetidos, tiempo desde la última visita y sugerencias de repaso |

## 4. Preparar la siguiente práctica (33–36)

El profesor podrá combinar prioridades de cobertura, antigüedad y examen. Elegirá una o varias zonas, duración, origen y destino. Podrá pedir descubrir calles, repasar las menos frecuentes, trabajar recorridos de examen, completar una zona o practicar cruces y rotondas. Si se desvía, la ruta se recalculará manteniendo el objetivo. Solo el recorrido realizado y confirmado dará progreso.

## 5. Qué habrá que comprobar antes de publicar (44–45)

Con el mapa descargado se podrá registrar, consultar el avance y las estadísticas sin internet. Al recuperar conexión se compartirán diseños, tramos recorridos y frecuencias por alumno. La grabación GPS completa permanecerá en el dispositivo de origen. Para recuperar partes de una clase antigua que queden fuera del mapa actual será necesario que aún exista la grabación en ese dispositivo.

Actualmente las zonas de Ajustes son nombres, el índice de calles para editar está en Windows y los perímetros originales se conservan en el PC de creación. Habrá que comprobar la disponibilidad de límites de barrios, sentidos y giros permitidos y preparar la edición móvil. Un dato cartográfico desconocido quedará por revisar. El GPS web necesita primer plano. La prueba física en iPhone sigue pendiente.

## 6. Orden de desarrollo propuesto y pruebas de aceptación

| Fase | Resultado que se podrá comprobar |
|---|---|
| 1. Asistente y editor | Probar un diseño existente, un barrio reconocible, un nombre ambiguo y otro inventado. Editar y reabrir sin perder ajustes. Excluir una calle y verificar el total en PC, móvil y tablet. |
| 2. Registro y progreso | Cruzar tres zonas sin seleccionarlas, repetir una calle y cubrir otra parcialmente. Comprobar el total sin duplicados al solapar zonas, editar límites, cambiar de profesor y recuperar grabaciones anteriores. |
| 3. Mapa y estadísticas | Ver el cambio en directo, consultar visitas y repeticiones, comparar dos alumnos y revisar el antes y el después. Repetir sin red y sincronizar dos veces sin duplicar. |
| 4. Sentidos y maniobras | Probar cruces, vías paralelas, rotondas, cortes de señal y correcciones en trayectos conocidos. Un tramo o giro dudoso debe quedar pendiente. |
| 5. Planificador | Generar una práctica con tiempo y objetivos elegidos, desviarse y comprobar que el nuevo recorrido conserva las prioridades. |

La planificación no autoriza cambios en datos reales, migraciones ni publicaciones. Se revisarán por separado cuando corresponda.
