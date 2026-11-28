# Guía de uso · SnowRunner Studio

[Portada](../README.md) · [Documentación](README.md) · [Última descarga](https://github.com/OscarD0823/auralis-snowrunner/releases/latest)

## Primer inicio

1. Instala **SnowRunner.Studio.Setup.exe** desde la última versión publicada para Windows x64.
2. Studio intenta detectar la instalación de SnowRunner. Si no la encuentra, elige el idioma y selecciona `initial.pak` con el asistente.
3. Deja que cargue la biblioteca. Después de una actualización o un mod, usa **Buscar contenido nuevo**.
4. Cierra el juego y conserva una copia de tu partida antes de guardar modificaciones.

SnowRunner Studio modifica configuraciones XML de `initial.pak`. No incluye SnowRunner ni sustituye su instalación.

## Partida en vivo

1. Abre Studio y SnowRunner, en cualquier orden. Carga una partida individual.
2. El indicador **Partida en vivo** confirma la conexión. Su panel permite desactivar la conexión automática, volver a conectar o consultar un error.
3. Selecciona un camión fuera del taller. Pulsa **Inicio / Home** en el juego, o **Abrir herramientas en el juego** desde Studio.
4. En **HERRAMIENTAS**, usa **Reparar y repostar** para restaurar el vehículo donde se encuentre, sin consumir dinero de la partida.
5. En Steam `1.907887.SNOW_DLC_19`, cierra el juego y pulsa **Preparar Cargas** en Studio una sola vez. Studio guarda una copia de `initial.pak` junto al archivo antes de habilitar la carga.
6. Abre la campaña y pulsa **Mayús + Inicio** o **Abrir Cargas en el juego** desde Studio. Engancha un remolque compatible, elige el destino y pulsa **Cargar** en SnowRunner. El juego comprueba los espacios disponibles y sujeta la mercancía como en un almacén.

En **Posición de Herramientas** puedes cambiar dónde aparece el menú. Por defecto, se coloca entre el seguimiento de la misión y el freno de mano. En ventanas de poca altura se coloca arriba en el centro.

Abre **Partida en vivo → Atajos del juego** para cambiar una tecla. Selecciona el atajo y pulsa la nueva combinación. **Restablecer atajos** recupera las teclas predeterminadas.

### Enderezar y teletransportar

En la campaña individual de la versión compatible de Steam, pulsa **Ctrl + Inicio** en el juego o **Enderezar camión** en Studio. SnowRunner recoloca el camión en el terreno donde está, junto con el remolque enganchado.

Mantén Studio abierto. Para el TP, marca un punto en una zona despejada del mapa actual. Después del autoguardado, vuelve al camión y pulsa **F8** dentro del juego. Elige un punto con **↑** o **↓** y confirma con **Intro**. **Retroceso** cierra el selector. También puedes usar **Partida en vivo → Leer ruta** para elegir un punto desde Studio.

**Inicio / Home** oculta y muestra el menú. **Desconectar** lo desactiva durante la sesión actual. Si la conexión la creó Studio, cerrar Studio también la retira; al abrir de nuevo el juego se conecta de nuevo cuando la opción automática está activada.

El estado **Conectado** indica que el menú está disponible, no que una operación de carga o reparación se haya ejecutado. El resultado de cada operación aparece en SnowRunner y lo guarda el propio juego. La compatibilidad de la conexión se comprueba en cada proceso nuevo.

Mientras SnowRunner esté abierto, prepara los ajustes XML en Studio y cierra el juego antes de **Guardar** o restaurar su paquete. Steam puede reemplazar el paquete al actualizar o verificar el juego. El panel indica si se puede volver a preparar Cargas.

## Bibliotecas y componentes

Vehículos y remolques tienen apartados separados. Motores, neumáticos y cabrestantes disponen de bibliotecas propias con sus variantes, compatibilidades y explicaciones.

Usa los filtros para contenido base, DLC y mods, o las vistas de favoritos y modificados. Los nombres proceden de los textos locales del juego; si falta una cadena en el idioma seleccionado, se muestra el nombre inglés.

## Editor

El vehículo permanece visible junto a los ajustes, con desplazamiento independiente y adaptación al dividir la pantalla. Cada parámetro muestra su explicación, original y recomendaciones **Poco / Medio / Alto** donde están disponibles.

El selector visual de neumáticos o suspensión aparece al editar ese tipo de componente. Es una previsualización: no guarda automáticamente ni cambia el modelo por modificar un motor o cabrestante.

Solo **Guardar** aplica los parámetros editados. Las recomendaciones son precauciones; no garantizan estabilidad para todo vehículo, mod o situación. Prueba los cambios gradualmente.

## Modelos e imágenes

- Las carátulas oficiales se extraen localmente de `gfx.pak`; una búsqueda de contenido nuevo comprueba y renueva su caché.
- Los modelos originales compatibles se leen de `shared.pak` y `editor.pak`, con ruedas y accesorios predeterminados definidos en los XML.
- Las miniaturas de neumáticos y algunas familias de remolques son representativas. El modelo original compatible se carga dentro del editor.
- Los mods pueden usar su miniatura incluida; los modelos compilados no compatibles conservan la carátula.
- Si un remolque no tiene imagen compatible, puedes asociar una PNG, JPEG o WebP local desde su menú contextual.

El visor no ejecuta el motor ni la física del juego. La escena animada, iluminación y terrenos son propios; no calcula agarre ni reproduce todos los materiales o animaciones. Usa los accesorios predeterminados y el primer esquema de pintura compatible, no los elegidos en una partida.

Puedes pausar, encuadrar y cambiar el terreno sin que eso guarde parámetros. La animación respeta la preferencia de movimiento reducido.

## Copias y restauración

Antes de editar el paquete se crea una copia de seguridad de `initial.pak`. Conserva ese respaldo y una copia independiente de tu partida. Las acciones de restablecer valores, importar y exportar permanecen disponibles en el editor.

Una actualización del juego puede reemplazar archivos o cambiar formatos: vuelve a buscar contenido y comprueba los valores originales antes de reaplicar modificaciones. No sustituyas a ciegas el paquete de una versión nueva por uno antiguo.

## Actualizaciones y soporte

La distribución es exclusiva de GitHub. Abre **Actualizaciones** con el botón ↻ de la cabecera (también desde Ajustes o Ayuda) y pulsa **Buscar actualizaciones** cuando quieras. No se consulta GitHub ni se descarga nada automáticamente.

Si hay una versión estable nueva, puedes **Descargar instalador**, leer la versión en GitHub o **Seguir con esta versión**. La descarga abre el navegador: no ejecuta el instalador ni cierra el editor. Guarda tus cambios y cierra el editor antes de ejecutar el instalador descargado. El instalador no distribuye modelos, texturas ni carátulas del juego.

Para informar de un problema, usa las [incidencias del repositorio](https://github.com/OscarD0823/auralis-snowrunner/issues). Indica la versión del programa, el vehículo o componente y el mensaje de error. No publiques partidas, datos personales ni paquetes completos del juego.

Consulta también los [avisos de privacidad](../PRIVACY.md).
