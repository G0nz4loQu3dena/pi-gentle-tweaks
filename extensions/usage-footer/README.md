# Usage footer — extensión local de Pi

Pie global, sin modificaciones al núcleo ni a `settings.json`. Se activa con `/reload` o en una sesión nueva.

## Diseño

- Las métricas se muestran **encima** de la fila de ruta, rama, nombre de sesión, proveedor, modelo y razonamiento.
- Una sola línea, sin etiquetas SESIÓN/CUENTA: entrada/salida acumuladas, cuotas con cuenta regresiva al reinicio y contexto/compactación automática.
- Ejemplo: `↑ 6 ↓ 851 │ 5h 78% ↻3h7m │ 7d 90% ↻2d2h │ Ctx 2.8% / 500.0k auto`.
- No se muestran caché (R/W/CH), costos, Extra, créditos, resets de créditos, plan ni antigüedad de actualización. Las cuotas de cuenta siguen siendo globales, no exclusivamente de Pi.
- La línea se recorta al ancho disponible, sin crear filas adicionales. El modelo y la ruta conservan su ajuste de líneas. Se mantienen los colores semánticos y los estados de otras extensiones.

Los porcentajes de ventanas muestran **usado** (verde <70 %, amarillo ≥70 %, rojo ≥90 %), no saldo restante. Anthropic añade 5h, semana y ventanas específicas cuando existen.

## Actualización y comandos

Solo se consulta el proveedor seleccionado. Consulta inicial y al cambiar de modelo; refresco cada 60 segundos, con repintado local cada 15 segundos. Cada consulta tiene un límite global de 15 segundos. Un fallo se muestra como no disponible, sin bloquear al agente ni reutilizar porcentajes de otra cuenta.

- `/usage-footer refresh`: forzar consulta de solo lectura.
- `/usage-footer off`: restaurar el pie original y detener consultas.
- `/usage-footer on`: reactivar.

No se inicia trabajo en modos print/JSON/RPC. Reload, cierre y cambio de modelo cancelan consultas pendientes. No hay persistencia de cuotas ni secretos.

## Proveedores

Se reutilizan **solo helpers** de `@narumitw/pi-usage@0.70.4` (MIT) para autenticar, verificar orígenes oficiales y consultar/normalizar información. No se activa su extensión: no se registran Fast mode, canjes de resets ni comandos que modifiquen cuentas.

La biblioteca incluye adaptadores para Anthropic, OpenAI, Codex, Copilot, Kimi, Moonshot, MiniMax, OpenRouter, DeepSeek, Fireworks, Vercel AI Gateway, Baseten, OpenCode Go, Command Code, Mistral, xAI y Z.AI. El modo de autenticación y los permisos de cada cuenta determinan la disponibilidad real; algunos proveedores requieren elegir un destino de facturación y aquí se indica como no disponible, sin elegirlo por el usuario.

Un nuevo login y modelo seleccionado no requiere editar el pie si su adaptador ya existe. Un proveedor desconocido conserva modelo, tokens y contexto; muestra cuota no disponible. **No existe una API universal de cuotas**: nuevos adaptadores requieren actualizar la dependencia, fijada deliberadamente en el lockfile. OpenAI nativo puede devolver solo estado de autenticación; no se toman las cuotas de otro login Codex por suposición.

La lectura especial de ventanas Anthropic usa el endpoint OAuth no documentado `https://api.anthropic.com/api/oauth/usage`, con el mismo emparejamiento seguro de credenciales de la biblioteca, sin redirecciones y con límite de 64 KiB. Puede cambiar por decisión de Anthropic.

## Verificación

En Pi 1.7.0 / Node 24:

```sh
cd ~/.pi/agent/extensions/usage-footer
npm test
tsc -p tsconfig.json
```

`tsconfig.json` referencia los tipos de la instalación local 1.7.0; actualizar esas rutas si se elimina dicha versión. Las pruebas resuelven automáticamente la versión activa de Pi. Cubren render estrecho/ancho, preservación de datos, unidades, valores ausentes, cancelación, resultados tardíos, restauración y límites de transporte. No hacen inferencia ni consultas autenticadas.

También se verificaron los endpoints reales (sin prompts) con los logins locales Anthropic y Codex. Esto comprueba la lectura de cuotas, no garantiza disponibilidad futura ni que las inferencias se cobren dentro del plan.

Para eliminar: mover esta carpeta fuera de `~/.pi/agent/extensions/` y ejecutar `/reload`.
