# SRS: router de lucasramos.uy

## Alcance

Separar la fuente del Worker `proxy` del repo Normativa a un repo independiente. Migración inicial sin cambios funcionales: source idéntico al archivo actual `normativa/www/worker/proxy.js`. Mantener rutas explícitas, root `www-7r1.pages.dev`, fallback `p-<nombre>`, tunnel Sentry, ingest PostHog, cookies y redirects existentes. No desplegar Cloudflare ni eliminar la copia original como efecto de crear el repo.

## Requisitos

- PRs y revisión antes de merge. Node 22 + pnpm; sin dependencias de runtime. Wrangler 4.149.0 fijado como herramienta de desarrollo; token solo como secret de GitHub.
- `proxy.js` es el ES module del Worker; tests aislados sin acceso al dashboard ni modificación live.
- Conservar el path upstream y query; normalizar rutas sin barra mediante redirects existentes.
- No modificar Profe/Normativa/root ni interceptar prefijos similares a una ruta.
- Ingest Sentry conserva allowlist de host/proyectos; PostHog mantiene su upstream y comportamiento.
- Snapshot de intemperie proviene de su Pages, no de API meteorológica ni cron del router.
- Auto-deploy solo desde main, validación de PR sin token, readback y rollback documentados.

## Despliegue y estado

GitHub Actions publica merges/push a main con Wrangler 4.149.0, sin bundle y sin módulos adicionales: dry-run debe producir un proxy.js byte-identical al source. Concurrencia serial sin cancelar despliegues en curso. No hay `workflow_dispatch` ni deploy desde ramas o PRs.

La lectura live del 12 de octubre de 2026 confirma nueve rutas propias, todas explícitas (más `lucasramos.uy/mes*`, que agrega el deploy de la PR de `/mes`; el guard acepta el estado anterior y el final, y exige las diez tras desplegar): `lucasramos.uy/2048*`, `lucasramos.uy/amargometro*`, `lucasramos.uy/edicion*`, `lucasramos.uy/intemperie*`, `lucasramos.uy/normativa*`, `lucasramos.uy/profe*`, `lucasramos.uy/rebote*`, `lucasramos.uy/simuladores*`, `lucasramos.uy/snake*`. La ruta ancha `lucasramos.uy/*` se quitó el 10 de octubre y no debe volver: un `wrangler deploy` con ella declarada reemplazaría las explícitas. El guard falló cerrado el 12 de octubre (run #8) porque esperaba las tres rutas anteriores; esta PR lo sincroniza. Wrangler reemplaza rutas del script desplegado; el resto de las rutas de la zona no se declaran como propias. Cuando se agregue o quite una ruta del proxy hay que actualizar `wrangler.toml` y `expectedRoutes` en la misma PR. El guard verifica el contrato antes de publicar y compara todas las asignaciones antes/después. Cambios paralelos requieren reconciliación, nunca reemplazo ciego.

Live: sin bindings/cron/flags, fecha 2026-09-23, logpush false, observabilidad activa (logs persistidos y muestreo 1, issues activos, traces desactivadas), workers.dev activo y previews desactivados. Placement vacío equivale a off. usage_model standard no se declara: Cloudflare documenta que esa opción ya no tiene efecto. keep_vars conserva variables del dashboard; no conserva bindings de otros tipos. Si el token carece de lectura de rutas/settings, el guard falla cerrado antes de deploy. No se promete éxito de los permisos sin ejecución real tras merge.

Rollback y verificación manual en README. Ningún cambio de source del proxy en esta PR de automatización. El source migrado incluye intemperie, ausente en la versión live 13dc333d; ese es el único cambio funcional del primer deploy.

Fuentes: https://developers.cloudflare.com/workers/wrangler/configuration/ (source of truth y rutas); https://developers.cloudflare.com/workers/wrangler/migration/deprecations/ (usage_model); https://developers.cloudflare.com/workers/wrangler/ci-cd/external-cicd/github-actions/ . Config verificado contra schema y dry-run de Wrangler 4.149.0.

## Aceptación

Byte-identical del source migrado, tests Node verdes y chequeo de sintaxis. Readback de archivos del nuevo repo. PR separada para cambios funcionales posteriores. Playtest de cada ruta contra upstream real y visual cuando afecta UI; no afirmar dominio live hasta verificar Worker desplegado. El fallback 404 global se coordina aparte, no se mezcla con esta migración.

## Privacidad

Repo público porque el source original es público. No subir credenciales, tokens, cookies ni exportaciones del dashboard. Mantener permisos y límites del Worker existentes. La migración no amplía audiencia de información privada.


## Fallback de 404 vacío para navegación pública

Una navegación GET/HEAD que acepte text/html y pertenezca a la allowlist pública del router puede recibir `/404.html` del origen www, manteniendo HTTP 404. Solo reemplaza respuesta 404 vacía o con whitespace; cualquier página propia, incluso HTML mínimo, se conserva. Inspección de stream clonado limitada a 4096 bytes y espera de 500ms por lectura; no consume el original. HEAD requiere Content-Length 0 explícito.

No aplica a API, ingest, assets, fuentes, rutas con extensiones o escapes de porcentaje, rutas privadas ni métodos de escritura. La allowlist se amplía expresamente al incorporar proyectos públicos; no se deduce privacidad de un nombre desconocido. Nunca lleva cookies ni datos de la request a www. El HTML de fallback es no-store; no copia caché, redirects ni headers del upstream. Si www falla, no es HTML o está vacío, conserva la respuesta inicial.

`/links` y `/links/*` tienen Worker propio y no atraviesan proxy: ese caso necesita su implementación aparte. La inclusión de links en la allowlist NO modifica ninguna route de Cloudflare. Se preservan íntegros los 404 propios de Profe y Normativa. No se cambian wrangler.toml, guard, rutas ni settings.

Aceptación: tests aislados para vacío/whitespace, página propia, JSON, assets, API, rutas privadas, método POST, HEAD, contenido grande y fallo del fallback. Playtest local del handler contra upstreams reales y capturas desktop/390 del resultado; PR valida sin deploy y merge a main publica automáticamente.


## Retirada de mes. (2027-01-01)

Se elimina la ruta explícita `/mes*` y su upstream de GitHub Pages. El estado previo permitido por el guard contiene doce rutas propias; el final contiene once, exactamente las mismas salvo `/mes*`. Se conserva la asignación de todos los demás Workers y la lógica de fallback global.


## Ruta directa para Simuladores (2027-01-01)

`lucasramos.uy/simuladores*` se transfirió al Worker `simuladores`, para poder cerrar su origen `workers.dev` y conservar Cloudflare Access y WAF del dominio. El proxy no debe declarar ni reenviar esta ruta. El guard verifica su asignación antes y después; las otras diez rutas propias y los demás Workers se preservan.


## Cierre del origen alternativo de proxy (2027-01-01)

El Worker `proxy` solo debe responder a sus diez rutas propias de `lucasramos.uy`. `workers_dev = false` y `preview_urls = false` quedan declarados en Wrangler y comprobados por el guard antes y después de cada deploy. No cambia ninguna ruta ni el código del proxy.
