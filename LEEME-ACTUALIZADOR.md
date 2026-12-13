# Actualizador automático de data.json

Cada 2 horas, GitHub ejecuta `scripts/update.mjs`, que consulta Shopify y Meta y actualiza `data.json`. No usa IA y es gratis. Si algo falla (token vencido, error de la API), el proceso queda en rojo y GitHub te envía un mail; `data.json` no se modifica.

## 1. Shopify: app del Dev Dashboard
Las apps nuevas de Shopify no entregan un token fijo `shpat_`: entregan un ID de cliente y un secreto, y el script pide solo un token Admin API (válido 24 h) en cada ejecución.
1. Entra en dev.shopify.com (Dev Dashboard) y crea una app.
2. En la configuración de la versión de la app, define los alcances (scopes): `read_reports` y `read_orders`.
3. Publica la versión e instala la app en la tienda `m0c0mb-ii.myshopify.com`.
4. En los ajustes de la app copia el ID de cliente y el secreto.

## 2. Meta: token y cuenta publicitaria
1. En Meta Business Suite > Configuración del negocio > Usuarios > Usuarios del sistema: crea uno (rol Empleado).
2. Asígnale la cuenta publicitaria con acceso de solo lectura (ver rendimiento).
3. Genera un token para ese usuario con la app del negocio, permiso `ads_read` y caducidad "Nunca".
4. Anota el ID de la cuenta publicitaria (solo los números, sin `act_`).

## 3. Cargar los secretos en GitHub
En el repositorio: Settings > Secrets and variables > Actions > New repository secret. Crea:
- `SHOPIFY_SHOP` (`m0c0mb-ii.myshopify.com`)
- `SHOPIFY_CLIENT_ID`
- `SHOPIFY_CLIENT_SECRET`
- `META_TOKEN`
- `META_AD_ACCOUNT_ID`

## 4. Probarlo
Pestaña Actions > "Actualizar data.json" > Run workflow. Si termina en verde, revisa el commit "Actualización de datos". Para recargar más historia, edita temporalmente el comando del workflow a `node scripts/update.mjs --dias 30`.

## Prueba local sin credenciales
Con Node 20 o superior:

    node scripts/update.mjs --fixture scripts/fixtures --dry-run --hoy 2026-12-09

Usa respuestas simuladas, imprime los días resultantes y no escribe nada. Con credenciales reales en variables de entorno, `--dry-run` hace lo mismo pero consultando las APIs.