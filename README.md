# FitLife

[**Abrir FitLife**](https://juanpaGS.github.io/JP-FitLife/)

Planificador personal para futbolistas que combinan equipo y gimnasio. Elegir el día de partido actualiza las sesiones de la semana y las referencias de alimentación. Dentro de cada sesión se puede consultar la técnica, cambiar ejercicios y registrar las series reales. El diario alimentario distingue entre platos previstos y alimentos consumidos.

## Primer uso

1. Abre **Mi perfil** para introducir tu peso y tus días disponibles o importar una copia personal.
2. En **Mi semana**, selecciona el próximo partido. Utiliza las flechas para configurar otra semana.
3. En **Alimentación**, completa el cuestionario antes de utilizar las propuestas. Las cantidades son estimaciones editables para adultos.
4. Abre **Entrenamiento** para registrar las cargas. **Progreso** reúne tus registros y permite comparar marcas de sprint y salto.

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

## Decisiones de ingeniería

- **Calendario local.** El planificador opera sobre fechas civiles y semanas que empiezan el lunes. El partido se configura por semana. La disponibilidad del deportista, los entrenamientos con el equipo y la proximidad del partido determinan el tipo de sesión.
- **Módulos de dominio.** El panel comparte fecha, perfil y mecanismo de persistencia con los módulos de entrenamiento y nutrición. Las reglas son deterministas y se pueden probar sin claves de API ni inferencia remota.
- **Uso sin cobertura.** Un service worker instala la aplicación bajo la subruta del repositorio. Al publicar cambios en los recursos precargados, actualiza la versión de caché en `sw.js`.
- **Datos personales.** Los registros se guardan en el almacenamiento local del navegador. La copia JSON de **Mi perfil** permite recuperarlos y moverlos entre dispositivos. Importarla sustituye el historial del dispositivo. El fichero contiene datos personales y debe guardarse en privado.
- **Catálogo externo.** Una consulta por código de barras envía el código a Open Food Facts. Sus datos son colaborativos. Revisa la etiqueta y los alérgenos del producto antes de registrarlo. [API y condiciones](https://openfoodfacts.github.io/openfoodfacts-server/api/)

## Alcance

Esta versión está pensada para un deportista por dispositivo. Las estimaciones de macros orientan la planificación y el registro. Las marcas de campo ayudan a observar tendencias, aunque por sí solas no establecen que el gimnasio haya causado un cambio de rendimiento. La documentación de referencia se puede consultar en los módulos correspondientes. [Consenso UEFA sobre nutrición en fútbol](https://doi.org/10.1136/bjsports-2019-101961)

Fotografías de [fútbol](https://images.unsplash.com/photo-1574629810360-7efbbe195018) y [alimentación](https://images.unsplash.com/photo-1512621776951-a57141f2eefd) de Unsplash. Tipografía Barlow Condensed bajo [SIL Open Font License](assets/font-license.txt).

Las secuencias fotográficas de los ejercicios proceden de [Free Exercise DB](https://github.com/yuhonas/free-exercise-db) y se incluyen para su consulta sin conexión.

## Desarrollo asistido por agentes

Astra coordinó los contratos de los módulos, el calendario y las pruebas de integración. DeepSeek implementó los dominios de entrenamiento y nutrición. Claude se encargó del soporte PWA y de revisar el registro de ejercicios alternativos. La coordinación durante el desarrollo es independiente de la ejecución de la aplicación. La versión publicada calcula el plan en el navegador y puede seguir usándose aunque se agoten las cuotas de los modelos.
