# Desarrollo · SnowRunner Studio

[Portada](../README.md) · [Documentación](README.md)

## Preparación

Requisitos: Windows x64, Node.js 22 o una versión compatible y npm.

```powershell
git clone https://github.com/OscarD0823/auralis-snowrunner.git
cd snowrunner
npm ci
npm run runtime:prepare
npm run check
npm start
```

No se incluyen archivos del juego. Para pruebas con modelos originales necesitas una instalación local compatible.

## Estructura

```text
src/main/             Proceso principal de Electron
src/renderer/         Interfaz Vue
src/modules/          XML, archivos, visor y funciones del editor
src/build-configs/    Configuración activa de compilación
scripts/              Pruebas y herramientas
docs/                 Guías, releases/ y archive/
.github/workflows/    Comprobaciones y publicación
```

Los avisos legales permanecen en la raíz: [LICENSE](../LICENSE), [NOTICE.md](../NOTICE.md), [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) y [PRIVACY.md](../PRIVACY.md). Algunos se usan durante la compilación; no se deben mover sin adaptar sus referencias.

## Comprobar cambios

```powershell
npm run check
npm run lint
npm test
npm run test:runtime
npm run runtime:check
node scripts/check-docs.mjs
```

Las pruebas visuales están en `npm run test:ui`. Para recorrer todos los modelos instalados, después de generar el ejecutable:

```powershell
$env:SNOWRUNNER_ALL_MODELS = '1'
node scripts/test-library-ui.mjs
Remove-Item Env:\SNOWRUNNER_ALL_MODELS
```

Revisa también las carátulas representativas y los formatos no compatibles. La carga correcta del modelo no garantiza identidad visual o física con el juego.

El comprobador de documentación valida enlaces locales, imágenes, índices de versiones y la versión documental, sin instalar dependencias. Se ejecuta también en GitHub Actions para cambios de documentación.

## Compilar y publicar

La conexión en vivo usa un componente nativo independiente basado en el commit `cbf396cb3f1f0f77ac7e3c72815cf90c7ff8a435` de [SnowRunner Tools Menu](https://github.com/hrobarikt/snowrunner-toolsmenu). `npm run runtime:prepare` aplica [el cambio de Cargas](../native/srtm-cargo.patch) en una copia, compila con Visual Studio Build Tools y CMake y prepara `.runtime-tools`. `npm run package` lo ejecuta también. `SNOWRUNNER_RUNTIME_SOURCE` permite usar un checkout local en ese mismo commit. La distribución incluye el código del componente con el cambio aplicado.

Studio prepara Cargas a partir de los scripts que ya forman parte del `initial.pak` local. Comprueba las huellas del ejecutable y los tres paquetes de scripts antes de reemplazar el módulo que comunica la zona de carga temporal con el juego. Los archivos del juego quedan fuera del instalador.

El instalador contiene el ejecutable y la DLL independientes, GPL-3.0, su licencia y `source.zip` con las fuentes completas. Un manifiesto conserva el commit y los SHA-256. No copies código del componente dentro del editor MIT ni retires sus fuentes de la distribución. Las pruebas de protocolo y ciclo de conexión no requieren el juego; validar reparación, repostaje y carga exige una partida real.

El icono procede de un maestro transparente propio, no de archivos del juego. `npm run icons:generate` exporta PNG/ICO y `npm run test:icons` valida los recursos; no es necesario Python ni una clave de API. Consulta el [diseño y prompt](icon-artwork.md).

```powershell
npm run build:exe
```

El instalador y sus archivos de actualización se generan en `out/make/squirrel.windows/x64`. La configuración activa usa Electron Forge y Squirrel; los antiguos preparativos de Store e Inno Setup están [archivados](archive/README.md) y no forman parte de la compilación.

Para publicar: actualiza la versión de `package.json`, `package-lock.json` y `docs/version-info.json`; añade `docs/releases/X.Y.Z.md` y su entrada en [CHANGELOG.md](../CHANGELOG.md), y ejecuta las comprobaciones. Crea y sube el tag `vX.Y.Z`; el flujo de publicación construye y adjunta Setup.exe, el paquete .nupkg y RELEASES. No reutilices tags publicados.

Las actualizaciones son manuales: `src/manual-updates.ts` consulta GitHub Releases solo desde la acción del usuario y valida versiones estables y el instalador del repositorio propio. No usa autoUpdater ni ejecuta instaladores; el enlace se abre en el navegador. Ejecuta `npm run test:updates` y las pruebas visuales del panel al cambiar este flujo. `docs/version-info.json` es metadato documental, no la fuente del actualizador.
