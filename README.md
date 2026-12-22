# Ráfaga

Juego de tiros en primera persona, rápido y de gráficos sencillos, que se juega en el navegador.
Contra bots o por internet, sin instalar nada y sin servidor propio.

## Jugar

- **Contra bots:** eliges escenario, dificultad (de Fácil a Pesadilla) y de 1 a 9 rivales.
- **Partida rápida en línea:** entra en una sala pública; si no hay ninguna, abre una con bots.
- **Crear sala:** genera un código y un enlace para invitar a hasta 9 personas.

## Modos

- **Todos contra todos:** recoges armas por el escenario y gana quien llegue antes a las bajas acordadas.
- **Juego de armas:** todos recorren la misma escalera (fusil, escopeta, plasma, lanzacohetes, francotirador y pistola). Cada dos bajas pasas a la siguiente y gana quien completa las seis. La munición es infinita y no hay armas en el suelo. Si te caes o te vuelas, pierdes una baja (nunca por debajo de cero).

Los dos modos están contra bots y al crear una sala. La partida rápida es siempre todos contra todos.

## Controles

| Tecla | Acción |
| --- | --- |
| W A S D | Moverse |
| Espacio | Saltar, doble salto y rebote en muros |
| Mayús o C | Deslizarse o agacharse |
| E | Impulso (cada 2 s) |
| Clic izquierdo / derecho | Disparar / mira del francotirador |
| 1 a 6, rueda, Q | Cambiar de arma |
| Tab | Clasificación |

Para ganar velocidad: corre, deslízate, salta y mantén Espacio para encadenar saltos.

## Armas

Pistola (munición infinita), fusil y escopeta desde el principio.
Plasma, lanzacohetes y francotirador se recogen en el escenario.

## Publicarlo en GitHub Pages

No hay que compilar nada. En **Settings → Pages**, elige *Deploy from a branch*, rama `main`, carpeta `/ (root)`.
Con el plan gratuito de GitHub el repositorio tiene que ser público (**Settings → General → Change visibility**).

## Probarlo en local

```sh
npm start   # http://localhost:8080
npm test    # física, escenarios y bots
```

Para probar el multijugador sin internet, arranca `npx --package=peer peerjs --port 9000` y abre `http://localhost:8080/?signal=9000` en dos ventanas.

## Cómo funciona el multijugador

Los navegadores se conectan entre sí con WebRTC. El servicio gratuito de [PeerJS](https://peerjs.com) solo los presenta; la partida no pasa por él.

- El navegador que abre la sala hace de anfitrión: lleva vida, bajas, objetos y bots.
- Si el anfitrión se va, otro jugador reabre la sala con el mismo código y se conserva el marcador.
- Cada jugador calcula su movimiento y sus aciertos, así que responde al momento, pero no hay protección seria contra trampas.
- Si la conexión directa no es posible, como suele pasar con datos móviles, los mensajes van cifrados por un servidor MQTT público (EMQX o HiveMQ). Va algo más lento y son servicios compartidos, pensados para pruebas.
- Al conectarse entre sí, los jugadores de una sala pueden llegar a ver la dirección IP de los demás.

## Estructura

| Archivo | Contenido |
| --- | --- |
| `js/config.js` | Armas, velocidades, reglas y escalera del juego de armas: aquí se ajusta el equilibrio |
| `js/maps.js` | Escenarios |
| `js/world.js` | Colisiones y movimiento |
| `js/game.js` | Reglas y sincronización |
| `js/bots.js`, `js/nav.js` | Comportamiento y rutas de los bots |
| `js/net.js`, `js/relay.js` | Salas, conexiones y repetidor |
| `js/view.js`, `js/models.js`, `js/textures.js` | Gráficos |
| `js/audio.js`, `js/hud.js`, `js/main.js` | Sonido, marcador, menús y entrada |

Usa [three.js](https://threejs.org) y [PeerJS](https://peerjs.com) (MIT) y la tipografía Archivo (OFL), incluidos en el repositorio con sus licencias.
