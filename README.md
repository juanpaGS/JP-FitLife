# FitLife

[**Abrir FitLife**](https://juanpaGS.github.io/JP-FitLife/)

Planificador personal para futbolistas que combinan equipo y gimnasio. Elegir el día de partido actualiza las sesiones de la semana y las referencias de alimentación. Dentro de cada sesión se puede consultar la técnica, cambiar ejercicios y registrar las series reales. El diario alimentario distingue entre platos previstos y alimentos consumidos.

## Primer uso

1. Abre **Mi perfil** para introducir tu peso y tus días disponibles o importar una copia personal.
2. En **Mi semana**, selecciona el próximo partido. Utiliza las flechas para configurar otra semana.
3. En **Alimentación**, completa el cuestionario antes de utilizar las propuestas. Las cantidades son estimaciones editables para adultos.
4. Abre **Entrenamiento** para registrar las cargas. **Progreso** reúne tus registros y permite comparar marcas de campo (test intermitente y sprints).

## Funciones para futbolistas

- **Carga del futbolista.** Anota cada partido o entreno con el equipo desde **Mi panel**: minutos, esfuerzo (1–10) y, en los partidos, posición, resultado, goles, asistencias, sensación y molestias. La carga de cada sesión es minutos × esfuerzo (UA) y se suma a la del gimnasio (si no anotas la duración de la sesión, se estima). La semana se compara con la media de las 4 anteriores: «Por debajo de lo habitual» (<0,8), «En tu rango» (0,8–1,3), «Subida notable» (1,3–1,5) o «Subida brusca» (>1,5), cada una con un consejo orientativo, no médico. **Progreso** muestra la temporada (julio a junio) y la carga de las últimas 8 semanas.
- **Pruebas de campo.** En **Progreso › Rendimiento en el campo** puedes hacer el *test intermitente 2×20 m (nivel 1)* con pitidos, voz opcional y pantalla siempre encendida. Pulsa «Aviso» cuando no llegues a la línea; al segundo aviso termina y se guardan la distancia, el nivel y el VO2máx estimado (distancia × 0,0084 + 36,4). El *cronómetro de sprint* (30 m o 10 m) da la salida con un pitido tras un retraso aleatorio y se para al tocar. Cada prueba muestra la última marca, la mejor y su evolución.
- **Tu semana.** Desde **Progreso** puedes crear una imagen con tu semana (gimnasio, fútbol, sueño, alimentación, peso y marcas) para compartirla o descargarla. Se genera en el dispositivo y tu nombre solo aparece si lo activas.
- **Escanear con la cámara.** En **Alimentación › Alimentos › Código de barras**, pulsa «Escanear con la cámara» (EAN-13, EAN-8 o UPC). Se comprueba el dígito de control y se busca el producto en Open Food Facts, al que solo se envía el código. En Safari se usa el lector [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (MIT, motor [zxing-cpp](https://github.com/zxing-cpp/zxing-cpp) Apache-2.0) incluido en `vendor/`; se descarga la primera vez que abres el escáner. Sin permiso de cámara siempre puedes escribir el código.
- **Escribe lo que has comido.** En **Registro**, escribe por ejemplo «2 huevos y una tostada con aceite». Revisa alimentos y gramos en la vista previa y pulsa «Añadir»; lo que no se reconozca se puede cambiar por otro alimento o pasar a «Comida libre».
- **Lista de la compra.** La pestaña **Compra** suma las propuestas de lunes a domingo, redondea a unidades de compra y agrupa por secciones del supermercado. Las casillas se guardan por semana y la lista se puede compartir o copiar.

En iPhone, abre el sitio en Safari, pulsa **Compartir → Añadir a pantalla de inicio** y activa **Abrir como app web** si aparece. Abre FitLife una vez con conexión. El plan, el catálogo integrado y el diario funcionan después sin cobertura. Consultar productos externos requiere internet.

## Desarrollo y pruebas

Sirve la carpeta desde un servidor HTTP local. La aplicación utiliza módulos JavaScript nativos y se publica directamente en GitHub Pages.

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

Abre [localhost:8080](http://localhost:8080). Ejecuta las pruebas con Node.js 22.12 o posterior.

```sh
node --test tests/*.mjs
```

Cada push y pull request ejecuta en GitHub Actions las pruebas y `node tools/update-sw.mjs --check`, que comprueba que `sw.js` está al día.

## Decisiones de ingeniería

- **Calendario local.** El planificador opera sobre fechas civiles y semanas que empiezan el lunes. El partido se configura por semana. La disponibilidad del deportista, los entrenamientos con el equipo y la proximidad del partido determinan el tipo de sesión.
- **Módulos de dominio.** El panel comparte fecha, perfil y mecanismo de persistencia con los módulos de entrenamiento y nutrición. Las reglas son deterministas y se pueden probar sin claves de API ni inferencia remota.
- **Uso sin cobertura.** Un service worker instala la aplicación bajo la subruta del repositorio. Al publicar cambios en los recursos precargados, actualiza la versión de caché en `sw.js`.
- **Datos personales.** Los registros se guardan solo en este dispositivo, en la base de datos del navegador (IndexedDB), sin cuentas ni servidores. Los datos de versiones anteriores, guardados en `localStorage`, se migran solos al abrir la app. **Mi perfil** muestra cuánto ocupan y si el navegador los protege contra el borrado automático. La copia JSON permite recuperarlos y moverlos entre dispositivos. Al importarla puedes **combinarla** con tus datos (se añade lo que falta; en los días que coinciden gana la edición más reciente o la versión que elijas) o **sustituirlo todo**. Si abres FitLife en dos ventanas y guardas en una, la otra pide recargar para no pisar cambios. El fichero contiene datos personales y debe guardarse en privado.
- **Catálogo externo.** Una consulta por código de barras envía el código a Open Food Facts. Sus datos son colaborativos. Revisa la etiqueta y los alérgenos del producto antes de registrarlo. [API y condiciones](https://openfoodfacts.github.io/openfoodfacts-server/api/)

## Alcance

Esta versión está pensada para un deportista por dispositivo. Las estimaciones de macros orientan la planificación y el registro. Las marcas de campo ayudan a observar tendencias, aunque por sí solas no establecen que el gimnasio haya causado un cambio de rendimiento. La documentación de referencia se puede consultar en los módulos correspondientes. [Consenso UEFA sobre nutrición en fútbol](https://doi.org/10.1136/bjsports-2019-101961)

Fotografías de [fútbol](https://images.unsplash.com/photo-1574629810360-7efbbe195018) y [alimentación](https://images.unsplash.com/photo-1512621776951-a57141f2eefd) de Unsplash. Tipografía Barlow Condensed bajo [SIL Open Font License](assets/font-license.txt).

Las secuencias fotográficas de los ejercicios proceden de [Free Exercise DB](https://github.com/yuhonas/free-exercise-db) y se incluyen para su consulta sin conexión.

## Desarrollo asistido por agentes

Astra coordinó los contratos de los módulos, el calendario y las pruebas de integración. DeepSeek implementó los dominios de entrenamiento y nutrición. Claude se encargó del soporte PWA y de revisar el registro de ejercicios alternativos. La coordinación durante el desarrollo es independiente de la ejecución de la aplicación. La versión publicada calcula el plan en el navegador y puede seguir usándose aunque se agoten las cuotas de los modelos.
