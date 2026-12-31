# Temperaturas BETA · Tiendas y limpieza

Canal Beta de la aplicación original para Android 10 o superior, rama `feature/registro-limpieza-local`. El paquete firmado `com.shanfoodsgroup.temperaturas` actualiza la instalación 1.7.0 cuando el usuario lo confirma. La aplicación independiente `com.shanfoodsgroup.temperaturas.beta` usa otro canal y otros datos.

**Antes de actualizar**, guarda el ZIP completo fuera de la aplicación. No desinstales, no borres los datos y no restaures un ZIP encima del historial tras una actualización normal. La versión anterior con código inferior no se puede reinstalar directamente.

En 1.7.0 elige **Ajustes → Beta → Buscar actualizaciones → Descargar APK**. Abre el archivo y confirma **Actualizar** en Android. Desde 1.8.0-beta.1, **Descargar e instalar** descarga la siguiente versión desde GitHub, verifica SHA-256, identificador, versión y firma y abre el instalador de Android. Si se solicita permiso, autoriza la instalación desde Temperaturas y vuelve. No hay instalaciones automáticas ni se envían registros o fotos al comprobar versiones.

## Equipos por tienda

- En Ajustes puedes añadir equipos sin un cupo fijo por tienda. Cada equipo mantiene sus propios límites. La capacidad práctica depende del teléfono y del espacio libre.
- A partir de 41 equipos, busca por nombre o ubicación en Ajustes. Las listas de equipos y los controles pendientes se muestran por páginas, sin ocultar el resto.
- Los avisos ya no se interrumpen al superar 1.000 equipos. Se admiten copias con más de 10.000 equipos, manteniendo las comprobaciones del archivo y de los registros.

## Primera prueba

1. Comprueba la tienda inicial y el historial. La tienda principal mantiene las tablas de 1.7.0, las fotos y el nombre de la empresa. Los ZIP nuevos incluyen todas las tiendas.
2. En **Ajustes**, configura razón social, CIF, nombre comercial, código, dirección, responsable y personal. Puedes crear sucursales y empresas. La tienda predeterminada de este dispositivo controla la pantalla de trabajo y los avisos. Los datos se guardan en local. Dos teléfonos no se sincronizan entre sí.
3. En **Limpieza → Plan**, comprueba primero los planes importados. Si procede activa la plantilla de 31 tareas una vez por tienda. Revisa posibles duplicados, fechas, instrucciones y productos con el plan vigente del establecimiento. La plantilla es una ayuda editable sin carácter oficial. Los turnos iniciales vencen a las 14:00 y a las 21:00. El ciclo quincenal se calcula cada 15 días. Los cambios de plan rigen desde mañana.
4. En **Hoy**, elige tu nombre. Cada fila muestra la imagen, una indicación breve y la hora. Toca la imagen o el nombre para ver el producto y las instrucciones o añadir una incidencia. Usa la cámara para la foto opcional y marca la casilla de la derecha al terminar. Activa **Solo pendientes** para reducir la lista. Las ilustraciones se pueden cambiar en **Plan** y nunca se guardan como fotos del trabajo. El control obligatorio abre el selector de fotos al marcar. La verificación diaria conserva el recuento en ese momento. Las tareas atrasadas se recuperan desde el historial con la fecha real de realización.
5. Los avisos de limpieza están desactivados inicialmente. Actívalos en Ajustes y autoriza las notificaciones de Android. Se usa la hora de cada tarea y un intervalo inicial de 30 minutos para los pendientes del día. El sistema puede diferir los avisos por ahorro de batería.
6. **Exportar** permite elegir empresa, tienda, fechas, tipo de informe, fotos y destino. Para limpieza usa el calendario mensual en PDF horizontal o el libro Excel de cuatro hojas. El ZIP de seguridad es independiente.

## Desarrollo de esta rama

El flujo `.github/workflows/release-cleaning-beta.yml` ejecuta las pruebas, construye y comprueba el identificador y la firma del APK. Solo crea prepublicaciones `vX.Y.Z-beta.N`. Para cada nueva compilación de distribución aumenta `versionCode` y `versionName` en Gradle y conserva la clave. Los cambios en la versión oficial requieren autorización separada.

---

## Documentación histórica del proyecto de origen

Las siguientes indicaciones corresponden al proyecto original. Para instalar y actualizar esta BETA, usa exclusivamente las instrucciones anteriores.


# Registro de Temperaturas (Android APK)

## 产品类型
这不是 PWA 安装包：**这是用于生成真正 `.apk` 文件的 Android Studio 项目源码**。应用内置 HTML/CSS/JS，离线运行，无需云端数据库；仅在用户点击“Buscar actualizaciones”时联网查询 GitHub 正式版本。

## 构建 APK（Windows Android Studio 或 GitHub Actions）

已添加 `.github/workflows/build-android-apk.yml`，可利用 GitHub 的云端 Android 构建环境编译，无须本机下载 SDK。参见 `COMPILAR_APK.md`。

正式 APK 通过 GitHub Actions 编译，并验证固定签名证书。成功构建后自动发布到 [GitHub Releases](https://github.com/xiankaishan4-commits/Registro-Temperaturas/releases/latest)，提供 APK 和 SHA256SUMS；Artifacts 仍保留。

## 方法二：本机 Android Studio
1. 在 Windows 安装 Android Studio（首次安装会下载 Android SDK 和 Gradle）。
2. 用 Android Studio 打开解压后的 `Registro_Temperaturas_Android_APK_Proyecto` 项目文件夹。
3. 等待 `Gradle Sync` 完成。采用 Android Gradle Plugin 8.7.3、Java 17、Android SDK 35。
4. 选择 **Build → Build Bundle(s) / APK(s) → Build APK(s)**。
5. 输出文件：`app/build/outputs/apk/debug/app-debug.apk`。
6. 将 APK 发给 Android 手机，允许安装来自该文件管理器的应用后安装。

每次发布仍应在真实设备上确认拍照、保存、备份、恢复功能。

## 操作
- 首次打开：Ajustes → 填写公司名称，添加设备或温度检查点及各自允许范围。
- 每天：记录 → 选择设备 → 输入温度、记录人、拍照。
- 数据全部保存在**手机的 Android WebView IndexedDB** 中；无需网络。
- 备份：Copias → Descargar copia ZIP；Android 弹出系统保存位置选择框，可选择本机或 Google Drive 文档提供程序。
- 分享：Copias → Compartir/Guardar en Drive；Android 调出系统分享菜单，可直接选择 Google Drive。
- 恢复：Equipos → Restaurar copia ZIP / JSON；合并新增设备和记录，保留已有记录及照片。

## 风险和限制
- **卸载 App 或清除 App 数据会删除全部本地记录及照片！** 定期（建议每日）将 ZIP 上传 Google Drive 或复制到电脑。
- CSV 不包含照片，ZIP 包含全部照片。ZIP 未加密，控制备份文件的访问权限。
- 导出/分享需要足够的手机临时存储空间。大 ZIP 可能占用较多内存，建议按日/周导出。
- 当前手机相机在照片选择器中出现；拍照后文件可能在系统相册里留有副本。
- 安卓手机系统时间不是可信审计时间；该版本不防篡改、无服务器校验；正式 HACCP/卫生稽查取证应按适用规则保存验证记录。
- 最低 Android 10 (API 29)。未上传 Google Play；调试 APK 不适合公开分发。
- 未内置自动上传 Google Drive。上传是通过 Android 系统的保存/分享流程由用户手动操作。
- 仅限一个手机作为主存储，没有多手机自动同步；更换手机须手动转移 ZIP。

## 文件
- `app/src/main/assets` – 离线 HTML/CSS/JS 和图标
- `app/src/main/java` – Android 原生 WebView、拍照文件选择器、备份保存/分享桥接器
- `app/src/main/AndroidManifest.xml` – Android 配置（INTERNET 仅用于手动检查版本，无自动安装权限）
- `app/build.gradle` – Android 构建配置

## v1.2.0-dev — Informe y control no realizado
- Se conservan los datos antiguos de IndexedDB, las fotografías y la copia `backup_datos.json`.
- Las anotaciones fuera de plazo declaran la hora **real** de medición y guardan por separado `recordedAt`; no es lícito inventar lecturas históricas.
- Las comprobaciones omitidas constan sin temperatura ni hora de medición. Una medición posterior se registra como una lectura nueva.
- Las correcciones nunca sobreescriben ni borran el original; enlazan con `supersedesId`, y la copia ZIP guarda ambas versiones.
- Exportaciones CSV/PDF: equipo, fecha real, hora real, temperatura, responsable. No se imprimen etiquetas internas de corrección/registro tardío en el informe, pero el fichero ZIP guarda la trazabilidad. El PDF no incluye fotos; estas se conservan dentro del ZIP.
- Controles pendientes anteriores: se enumeran hasta los últimos siete días **a partir de la primera ejecución de esta versión**, sin asumir omisiones previas desconocidas.
- El proyecto no modifica la firma de instalación: los APK debug compilados con claves diferentes **NO** se pueden instalar como actualización sobre una versión previa. Antes de cambiar de APK, exporte y verifique el ZIP de respaldo. Para actualizaciones fiables configure una clave de firma privada permanente fuera del repositorio público.
- Este código y APK de prueba deben probarse en móvil real. No hay verificación de horario independiente del reloj del móvil ni auditoría a prueba de manipulaciones.


## APK firmado y actualizaciones

Las compilaciones de producción utilizan una única firma persistente (PKCS12). Configure los cuatro GitHub Actions Secrets siguiendo [SIGNING_SETUP.md](SIGNING_SETUP.md). El APK resultante se crea mediante `assembleRelease` y comprueba su certificado SHA-256. **Nunca incluya archivos de clave o contraseñas en el repositorio.**


## Informes de temperatura v1.3.0 (sin internet)

- **Informes → Exportar informe PDF**: un PDF A4 legible con dispositivo, fecha y hora real de medición, temperatura, responsable y foto integrada. Disponible un acceso directo **PDF de hoy** en Inicio.
- **Informes → Exportar CSV**: tabla con columnas para Excel, sin imágenes.
- **Equipos → Copias de seguridad**: ZIP completo con `backup_datos.json` y fotos base64 conservadas; exportación técnica JSON opcional y restauración aditiva desde ZIP/JSON.
- Desde la versión 1.7.0 los informes se generan localmente. El ZIP de informes contiene solo documentos PDF.
- Los registros omitidos se muestran sin hora ni temperatura inventadas; no se añade el texto «Registro tardío» al informe. Se mantiene la auditoría interna.
- El límite anterior de 180 controles se eliminó en la versión 1.7.0.
- No se modifica el esquema IndexedDB, los IDs, los datos guardados ni el formato de backup v2.
- Se mantiene el paquete `com.shanfoodsgroup.temperaturas`, el certificado de firma permanente y se incrementa `versionCode` a 5 para permitir actualización de v1.2.1.


## Exportación Excel (v1.3.1)

En «Informes», seleccione equipo y fechas o pulse «Hoy», «7 días», «Este mes», «Mes anterior» o «Todo». **Exportar Excel organizado** guarda un archivo `.xlsx` real sin conexión y con filtros por fecha y equipo. Incluye «Resumen diario», «Resumen equipos», «Registros» y, para un periodo de hasta 24 meses diferentes, pestañas por mes. Las columnas de fecha, hora y temperatura son valores numéricos reales de Excel, no texto pegado en una sola columna. Se congelan encabezados. «Exportar CSV» sigue disponible y ahora escribe `sep=;` para que Excel detecte el separador de las columnas en España. El informe PDF con fotografías y las copias ZIP/JSON no cambian.

El informe no inventa horas ni temperaturas para controles omitidos. El Excel no lleva fotografías: para inspecciones sanitarias se utiliza el PDF con fotos.


## ExcelJS exportación mensual v1.4.0

El APK lleva ExcelJS 4.4.0 integrado sin dependencia de red. El archivo Excel .xlsx contiene exactamente dos hojas: **Resumen Mensual** (equipos personalizados como filas, días del mes como columnas, lecturas múltiples en la misma celda, observaciones amarillas y ausencia de lectura en blanco) y **Registro Detallado** (6 columnas tipadas, filtros, cabecera fija y fecha/equipo/hora ascendentes). Se puede escoger mes y equipo; el orden de los equipos es natural (1, 2, 10) o el campo opcional Orden. PDF, CSV y copia ZIP/JSON mantienen su formato y operación. No se modifican IndexedDB ni fotos.

## Excel por fechas (v1.4.1)

La exportación `.xlsx` utiliza ahora **Desde / Hasta** y **Equipo** como PDF y CSV. Es posible escoger días sueltos, semanas y rangos entre meses o años (hasta 36 meses por archivo). Si el rango está dentro de un solo mes, el libro contiene **Resumen Mensual** y **Registro Detallado**. Para un rango de varios meses se genera **Resumen AAAA-MM** para cada mes más un único **Registro Detallado** para todo el intervalo. Las columnas incluyen solo los días del rango elegido; las filas de equipos siempre provienen de IndexedDB y su orden personalizable. «Todo» deduce el rango de las mediciones existentes. Sin cambios de almacenamiento, fotografías, PDF ni copias ZIP/JSON.

## Categorías y límites independientes (v1.6.0)

- Categorías: **Refrigeración, Congelación, Ambiente, Alimentos calientes y Personalizado**. Cambiar la categoría nunca modifica el mínimo ni el máximo. Los equipos nuevos requieren límites explícitos; se admiten decimales con coma o punto y signo positivo/negativo.
- Cada medición requiere responsable y fotografía (también las anotaciones posteriores). Una corrección puede conservar la fotografía original. Los controles declarados «sin medición» siguen sin temperatura ni foto inventadas.
- Las mediciones fuera de rango muestran una alerta roja; se guardan si se rellena **Acción correctiva**. Las mediciones sucesivas se añaden con IDs distintos: AHT 01 a las 09:00 con −19,2 °C y a las 21:00 con −17,5 °C conservan ambas entradas.
- Las nuevas mediciones guardan `minTemp`, `maxTemp` y `equipoTipo` como campos adicionales. El historial y los informes usan los límites guardados de esa medición; una corrección usa los límites originales. Cambiar el equipo después no reinterpreta la alerta histórica. Para registros antiguos sin límites guardados, se conserva `fueraDeRango` si existe; si no, el historial utiliza el rango del equipo disponible. No se pueden reconstruir límites históricos que nunca se guardaron.
- Se mantienen nombre de empresa, paquete Android, origen WebView, bases IndexedDB, IDs existentes y formato de copia v2. La restauración sigue siendo aditiva: un ID existente conserva sus datos locales y su configuración. Una copia antigua sin empresa conserva el nombre actual. Los registros antiguos sin foto o responsable se importan sin inventar datos; los requisitos nuevos se aplican al guardar nuevas mediciones.
- `versionCode 10`, firma permanente existente. Ver [TESTING_TEMPERATURES.md](TESTING_TEMPERATURES.md) para las pruebas automatizadas y comprobaciones en móvil pendientes.

## v1.6.1 — Mediciones reales y actualizaciones manuales

- Se guarda cualquier temperatura numérica real, incluso fuera de los límites independientes del equipo. La alerta roja permanece; Acción correctiva es opcional. Nunca se ajusta automáticamente la lectura al rango.
- En Historial → Añadir acción correctiva se anota texto, autor y fecha de registro. Se añade una revisión enlazada; temperatura, equipo, foto, responsable original, hora de medición y límites guardados permanecen intactos. Historial de auditoría muestra las revisiones y ZIP/JSON conserva todas.
- Al final de Ajustes se muestra la versión de `BuildConfig.VERSION_NAME` (fuente única: `app/build.gradle`) y Buscar actualizaciones. La consulta HTTPS solo lee el último Release oficial de este repositorio; no transmite mediciones, fotos ni datos de empresa. Informa de versión actual/nueva, falta de APK, fallo de red/consulta y tiempo agotado. Los enlaces se abren en el navegador; no hay instalación automática.
- Versión 1.6.1, versionCode 11. Mismo paquete, origen WebView, bases locales y certificado permanente que v1.6.0. Actualizar sobre la aplicación existente, sin desinstalar ni borrar datos.
- CI ejecuta regresiones, compila y valida certificado, paquete y versión embebida. Publica primero como borrador, descarga y compara los bytes, publica el Release y verifica la descarga pública. Nunca reemplaza un APK publicado distinto.

## v1.7.0 — Informes semanales con fotos

En **Informes**, elige equipo y fechas. **7 días** genera un único PDF, aunque haya más de 180 controles. También se mantienen juntos los periodos de hasta 13 días y los informes de hasta 180 controles.

Para intervalos mayores con más de 180 controles, la aplicación reparte las fechas en bloques de al menos siete días. En noviembre se cubren los días 1–8, 9–16, 17–23 y 24–30. Se omiten los bloques vacíos. Un único bloque se guarda como PDF y varios se guardan juntos en un ZIP de informes. Extrae los PDF desde Archivos. No uses ese ZIP para restaurar datos.

Cada fotografía se adapta al tamaño de impresión. El original y el historial local se conservan. Cada parte terminada se escribe en el archivo temporal de Android antes de generar la siguiente. La aplicación solicita un solo destino al terminar. Las copias completas ZIP/JSON siguen disponibles en Ajustes.

Se incluyen el registro de limpieza y sus informes, la paginación del historial y los canales de actualizaciones de la serie 1.7.0 Beta. El paquete y el certificado se mantienen. El código de versión sube a 16.
