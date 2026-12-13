# Actualizador automático de data.json

Cada 2 horas, GitHub ejecuta `scripts/update.mjs`, que consulta Shopify y Meta y actualiza `data.json`. No usa IA y es gratis. Si algo falla (token vencido, error de la API), el proceso queda en rojo y GitHub te envía un mail; `data.json` no se modifica.

## 1. Shopify: token de acceso
1. En el admin de Shopify: Configuración > Apps y canales de venta > Desarrollar apps > Crear una app.
2. En "Configuración de la API de Admin" marca los permisos: `read_reports`, `read_orders` y `read_analytics` (si aparece).
3. Instala la app y copia el "Token de acceso de la API de Admin" (empieza con `shpat_`; se muestra una sola vez).
4. Anota también el dominio interno de la tienda, del tipo `xxxx.myshopify.com`.

## 2. Meta: token y cuenta publicitaria
1. En Meta Business Suite > Configuración del negocio > Usuarios > Usuarios del sistema: crea uno (rol Empleado).
2. Asígnale la cuenta publicitaria con acceso de solo lectura (ver rendimiento).
3. Genera un token para ese usuario con la app del negocio, permiso `ads_read` y caducidad "Nunca".
4. Anota el ID de la cuenta publicitaria (solo los números, sin `act_`).

## 3. Cargar los 4 secretos en GitHub
En el repositorio: Settings > Secrets and variables > Actions > New repository secret. Crea:
- `SHOPIFY_SHOP` (ej. `xxxx.myshopify.com`)
- `SHOPIFY_TOKEN`
- `META_TOKEN`
- `META_AD_ACCOUNT_ID`

## 4. Probarlo
Pestaña Actions > "Actualizar data.json" > Run workflow. Si termina en verde, revisa el commit "Actualización de datos". Para recargar más historia, edita temporalmente el comando del workflow a `node scripts/update.mjs --dias 30`.

## Prueba local sin credenciales
Con Node 20 o superior:

    node scripts/update.mjs --fixture scripts/fixtures --dry-run --hoy 2026-12-09

Usa respuestas simuladas, imprime los días resultantes y no escribe nada. Con credenciales reales en variables de entorno, `--dry-run` hace lo mismo pero consultando las APIs.