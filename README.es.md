# pp-suite

### Suite pragmática y optimizada para el desarrollo guiado por especificaciones con IA

[![ci](https://github.com/GabrielV-Engineer/pp-suite/actions/workflows/ci.yml/badge.svg)](https://github.com/GabrielV-Engineer/pp-suite/actions/workflows/ci.yml)
[![Licencia: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![estado: pre-alfa](https://img.shields.io/badge/status-pre--alpha-orange.svg)

[Read in English →](README.md)

**Construye con IA. Conserva el volante.**

**pp-suite es un framework de código abierto para construir con Claude Code proyectos que tienen que durar.** Une el desarrollo
guiado por especificaciones (SDD), las rebanadas verticales y los tests, con TDD estricto cuando lo necesitas, en un solo flujo
que **te acompaña durante todo el proyecto: desde la idea y el diseño hasta cada mejora posterior.** El agente avanza hasta que
una decisión es tuya, y el código comprueba las reglas clave.

**Te da control y registro de todo el proyecto.** Frontend, backend, datos, seguridad, observabilidad, bugs, deuda técnica y git
se siguen en un mismo lugar. **Cada archivo puede calificarse, de prototipo a producción o más, para saber qué refactorizar
primero, y lo pendiente queda a la vista.** El diseño no cambia sin tu decisión, y semanas después todavía puedes decir qué se
decidió, quién lo decidió y por qué.

**Funciona desde el primer día y se adapta a ti.** Trae una base lista para planificar, programar, probar y revisar, así que no
tienes que explicarle a la IA cómo trabajar en cada proyecto. Tú cambias lo que quieras: el ciclo, los estándares, las prácticas
y las herramientas. Eliges una vez tus skills y servidores MCP, y pp-suite le indica al agente cuándo usarlos.

> **Hecho para Claude Code, y solo para Claude Code.** pp-suite usa los hooks y las skills de Claude Code para mantener
> al agente dentro de las reglas, así que no funciona con otros agentes de código.

## En 30 segundos

- **Qué es:** un paso de diseño, un ciclo de construcción y un pequeño verificador de línea de comandos (`ppc`) que se
  conectan a Claude Code.
- **Para quién:** quien quiere que un agente construya un proyecto real, no una demo, sin perderle el rastro.
- **Qué haces tú:** escribes **`/pp`** en el chat. El agente avanza solo hasta que una decisión es tuya, y entonces te
  pregunta en un panel, con una línea por opción que dice qué pasa si la eliges.

Sigue con: [cómo usarlo](docs/how-to-use.md) (una primera sesión) · [cómo funciona](docs/how-it-works.md) · [comandos](docs/commands.md) · [qué impone cada regla](docs/enforcement.md).
Esos documentos están en inglés.

## Un proyecto entero a la vista

| Aspecto | Cómo lo controlas |
|---|---|
| **Avance** | `ppc next` dice qué sigue y a quién le toca |
| **Frontend** | Apruebas un mockup por pantalla; al cerrar, se comprueba la aplicación real |
| **Backend y datos** | Cada componente tiene límites, y se avisa si una rebanada se sale |
| **Seguridad y observabilidad** | Eliges el nivel según el diseño, y cada rebanada a la que aplica dice al cerrar si se cumplió |
| **Madurez del código** | Cada archivo puede recibir un nivel, `prototype`, `mvp`, `production` o `hardened`, según una [lista de comprobación fija](docs/maturity.md) |
| **Bugs** | Un arreglo parte de un test que reproduce el fallo |
| **Deuda técnica** | Cada entrada espera tu decisión y puede asignarse a la rebanada que la paga |
| **Git** | Una rama por rebanada, si quieres, y auditorías comparadas con los commits reales |
| **Listo para producción** | `ppc release-check` dice qué lo impide, qué conviene mirar y qué no puede comprobar |

## Hazlo tuyo

pp-suite funciona con sus valores por defecto desde el primer día. Lo que no encaje contigo, lo cambias:

- **Tu forma de trabajar.** Di "quiero primero los tests de integración" y decide si vale solo para esta vez, para este proyecto
  o para todos los tuyos.
- **Tus herramientas.** Eliges una vez qué skill, plugin o servidor MCP usar para cada función. pp-suite se lo indica al agente
  en las rebanadas que lo necesitan y registra si se usó.
- **Tu nivel de rigor.** Ciclo ligero, con tests y código juntos, o TDD estricto, con los tests que aprobaste bloqueados.

## A favor y en contra

| A favor | En contra |
|---|---|
| Retomas el proyecto semanas después sin reconstruir el contexto | Genera registros: cerca del 70% de los commits en el primer proyecto |
| Las reglas clave las comprueba el código | Algunas aún dependen del criterio del agente |
| Decides en un panel que dice qué hace cada opción | Si apruebas sin leer, pierdes la ventaja |
| Trae una base lista que puedes cambiar | Hay conceptos que aprender, y solo funciona con Claude Code |
| Ya se construyó un proyecto real con él | Es pre-alfa y solo lo ha usado su autor |

**Para un cambio pequeño y claro, un buen prompt es más barato.**

## El problema que resuelve

Los agentes de IA escriben código rápido. Lo que sale mal no es la primera hora; es la segunda semana.

- **El agente adivina.** Sin un diseño fijo, inventa un stack, una tabla o una API que nadie pidió.
- **El agente se desvía.** Reescribe el diseño o una regla de la que dependías, añade funciones, o debilita un test
  hasta que pasa.
- **Pierdes el control.** Nadie recuerda *por qué* se hizo algo, los atajos se olvidan y responder "¿dónde estamos?"
  lleva una tarde.
- **O lo contrario:** tantos documentos y pasos que revisar cuesta más que escribir el código.

pp-suite responde a cada uno con un hook que detiene el paso o una verificación que lee git: un diseño que la
construcción no puede editar, rebanadas con una cerca, tests que el agente no puede debilitar, un registro de deuda, y
decisiones escritas junto al trabajo. Algunas reglas piden criterio y solo se piden; [qué impone cada regla](docs/enforcement.md)
dice cuáles.

Los desarrolladores con experiencia ya trabajan así. En un estudio de 13 profesionales observados y 99 encuestados,
["conservan su autonomía en el diseño y la implementación del software"](https://arxiv.org/abs/2512.14012) en vez de hacer
vibe coding (traducción nuestra de *"retain their agency in software design and implementation"*). pp-suite lo vuelve la
forma por defecto y deja registro de ello.

## Qué reportan otros, y qué hace pp-suite al respecto

| Dónde ocurre | Qué sale mal | Lo reporta | Qué hace pp-suite |
|---|---|---|---|
| Vibe coding, un prompt simple | El agente hace más de lo que se pidió | Nuestras corridas: una petición ambiciosa de una frase produjo 4,6 veces el código de producción y construyó lo que el diseño lista como fuera de alcance; una frase clara no ([informe](docs/experiment-report-2.md)) | Un diseño que la construcción no puede editar; cada rebanada tiene una lista de lo que **no** hace |
| Cualquier agente que escribe tests | Los tests se saltan, se simulan o se borran para llegar al verde | [Kent Beck](https://www.kentbeck.com/summaries/augmented-coding-beyond-the-vibes/) sobre agentes que borran tests; Böckeler: ["agents still sometimes skipped or faked the red step"](https://martinfowler.com/articles/exploring-gen-ai/tdd-in-the-agent-loop.html) (los agentes a veces se saltan o simulan el paso rojo) | En el ciclo estricto los tests aprobados se bloquean, y `ppc check-git` lee la historia en CI, cuando el estándar de CI es `github` o `gitlab`. El ciclo ligero no tiene bloqueo, y lo dice |
| Desarrollo guiado por specs, al pie de la letra | Especificar todo, planificar todo, construir todo: la sorpresa llega al final | Marmelab: ["SDD reminds me of the Waterfall model"](https://marmelab.com/blog/2025/11/12/spec-driven-development-waterfall-strikes-back) (me recuerda al modelo en cascada) | Diseñar una vez, ligero; la rebanada 1 funciona de punta a punta; una rebanada que encuentra el diseño mal abre una solicitud de cambio |
| Desarrollo guiado por specs, al pie de la letra | Revisar cuesta tanto como escribir | Marmelab: "review time doubles" (el tiempo de revisión se duplica) cuando la spec ya contiene código | El agente escribe los registros y una persona decide: unas 50 decisiones en el proyecto corto. Los registros fueron cerca del 70% de los commits, y ese costo es real |
| Entregar el volante | Las decisiones que importan salen de tus manos | El estudio de arriba: los profesionales conservan el control del diseño y la implementación | Las aprobaciones son de una persona, un clic en el panel; el agente no puede aprobar por ti |
| Un proyecto que dura más que el chat | Se pierden el *porqué* y los atajos | Nuestro primer proyecto, un desarrollador | Estado en archivos y git; cada atajo es deuda que una persona decide; `ppc next` responde "¿dónde estamos?" en una línea |

Esta tabla dice qué reportan otros. No es una prueba de pp-suite; lo que medimos está [más abajo](#cómo-se-probó-con-honestidad).

## Cómo funciona

```
 tu idea ─► The Architect ─► diseño ─► decides qué se queda ─► rebanadas ─┬─► construir ─► auditar ─► decides la deuda
            (entrevista)     verificado  de lo añadido         planificadas│
                                  ▲                                         │
                                  └──── "el diseño está mal": solicitud de cambio, tú decides ◄─┘
```

| Paso | Tú | El agente |
|---|---|---|
| 1. Diseño | Respondes la entrevista | Investiga y propone un diseño completo: stack, componentes, datos, metas de calidad, qué queda fuera |
| 2. Entrega | Conservas o cortas cada extra que añadió la herramienta | Lo convierte en un diseño verificado y marca lo que nunca pediste |
| 3. Interfaz | Apruebas una maqueta por pantalla | Diseña contigo pantallas, estados y un sistema visual, cuando el proyecto tiene frontend |
| 4. Rebanadas | Apruebas la lista, y luego cada rebanada | Propone rebanadas verticales finas a partir del diseño |
| 5. Construcción | — | Construye una rebanada, tests y código juntos, en commits pequeños |
| 6. Cierre | Decides la deuda que registró | Escribe la auditoría: qué cambió, qué quedó fuera, qué sigue abierto |
| 7. El diseño estaba mal | Decides el cambio | Se detiene y abre una solicitud de cambio; el diseño se revisa y las rebanadas afectadas quedan marcadas |

### Un solo bucle, no un equipo de agentes

`/pp` es un solo bucle de agente en tu propia sesión. Ningún modelo decide quién sigue: lo hace `ppc next`, en código
común, a partir de los archivos y la historia de git. Lo que debe pasar siempre es un hook, lo que debe responder igual
cada vez es `ppc`, el orden de los pasos es una skill, y el estado del proyecto son archivos y git, así que una sesión
puede terminar y la siguiente retomar. Es la forma que
[Anthropic recomienda](https://claude.com/es/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop)
para los agentes: menos subagentes, los pasos en skills, las restricciones duras en herramientas. El único segundo agente es
un revisor opcional del trabajo terminado, que no lo construyó. **No hemos medido que un solo bucle funcione mejor que
varios agentes.** [Más](docs/how-it-works.md#one-loop-not-a-team-of-agents).

### Una rebanada atraviesa todo el stack

El diseño nombra cada **componente** y su tipo: `frontend`, `backend`, `database`, infraestructura o biblioteca, con los
archivos que le pertenecen y de qué puede depender. Así el agente y tú comparten el mismo mapa del proyecto:

- **Base de datos:** el modelo de datos y sus reglas viven en el diseño. El verificador rechaza un frontend que hable
  directamente con la base de datos, y una construcción no puede cambiar el diseño por su cuenta.
- **Backend:** cada rebanada lista los componentes que toca; antes de escribir código, `ppc touches` señala cualquier
  archivo que quede fuera de ellos, para que la rebanada no se extienda en silencio al resto del sistema.
- **Frontend:** `.architect/ui.md` guarda las pantallas, sus estados, el sistema visual (con el contraste de cada par de
  colores) y las maquetas que aprobaste. Cada capacidad del frontend necesita una pantalla, una rebanada nombra las
  pantallas que construye, y no puede cerrarse hasta que su auditoría diga qué mostró la app real, con capturas.
- **Estado:** `ppc next` dice a quién le toca y el comando exacto; `ppc status` muestra cada rebanada, su fase y lo que
  espera por ti. Una capacidad sin rebanada es un error, así que nada del diseño queda sin planificar en silencio.

Así la planificación no es un documento aparte que envejece: el plan *son* las rebanadas, y su estado se verifica contra
la historia real de git.

## Qué obtienes

| Obtienes | Cómo | Evidencia |
|---|---|---|
| **Un diseño que sigue siendo tuyo** | El diseño se verifica; durante una rebanada un hook bloquea sus cambios, y `ppc check-git` detecta uno que se haya colado; un cambio pasa por una solicitud que tú decides | En una prueba lado a lado, Spec Kit solo reescribió el diseño y quitó una regla de la base de datos. pp-suite no, y ahora una verificación lo detecta ([prueba](docs/e2e-test-report.md)) |
| **Piezas pequeñas que siempre funcionan** | La primera rebanada es el sistema más fino que funciona de punta a punta; cada una después añade un comportamiento visible, con una lista de lo que **no** hace | En corridas controladas, una petición ambiciosa de una frase produjo 4,6 veces el código de producción, con funciones que el diseño excluye; una rebanada estrecha lo mantuvo acotado. Una petición clara de una frase igualó a la rebanada y costó menos ([informe](docs/experiment-report-2.md)) |
| **Tests que el agente no puede debilitar** | En el ciclo estricto, un hook bloquea los cambios a los tests que aprobaste; en cualquier ciclo, `ppc check-git` verifica la auditoría de cada rebanada contra los commits reales | Los tests del guardián y del verificador corren en cada push |
| **Deuda que no se olvida** | Cada atajo se vuelve una entrada en `.sddpp/debt.yaml`; una persona la decide, y se puede asignar a la rebanada que la paga | En el proyecto corto de abajo se pagaron 18 de 34 entradas y cada una de las demás tiene una decisión |
| **Decisiones que perduran** | Las aprobaciones, las solicitudes de cambio y los extras se registran con quién decidió y por qué | Una sesión nueva respondió "¿qué hago ahora?" sin buscar |
| **Tú decides, el agente propone** | Los comandos solo para personas pasan por un panel de preguntas; un hook deja pasar solo el comando que elegiste, una vez | Unas 50 decisiones en el proyecto corto, cada una con un clic |

## Un proyecto corto con pp-suite

Una app de escritorio para un único usuario profesional, desde una carpeta vacía hasta una primera versión que funciona:
un proceso local de datos, una base de datos, una interfaz en React y un servidor que deja a un asistente de IA leer los
datos de la app. Un desarrollador, Linux, 18 días de calendario. El relato completo es el
[informe del primer proyecto real](docs/first-real-project-report.md). Tres cosas muestran para qué sirve el método:

- **Se detuvo en vez de improvisar.** La entrega marcó 13 cosas que el diseño añadió sin que nadie las pidiera; el
  desarrollador conservó 9 y cortó 4 en cinco minutos. La primera rebanada encontró un conflicto real en el diseño (la
  política de seguridad estricta bloqueaba el puente entre la interfaz y el backend), el agente abrió una solicitud de
  cambio, y la decisión se tomó y se aplicó en seis minutos.
- **Decidió con números.** Antes de comprometerse con un motor de procesamiento, una rebanada con tiempo acotado midió dos
  candidatos con la misma entrada: uno tardó 573 s para 46 minutos de audio y cumplió la meta del diseño; el otro tardó
  2.350 s y no.
- **Se le escapó algo, y eso quedó en el registro.** La app real no se había abierto en 23 rebanadas, porque todos los tests
  de interfaz usaban un sustituto del backend. Usar la app lo encontró. El arreglo entró en el propio pp-suite: una
  rebanada con pantallas ahora necesita la app real abierta y capturada.

| Resultados en la primera versión | |
|---|---|
| Rebanadas hechas | 34 de 40 planificadas (6 quedan para la siguiente versión) |
| Código | unas 6.500 líneas de producción y 6.500 de tests; 560 tests pasan, verificación estricta de tipos limpia |
| Cambios de diseño | 21 solicitudes de cambio, cada una decidida por una persona, con su razón registrada |
| Deuda técnica | 34 entradas registradas: 18 pagadas, 13 abiertas, 2 aceptadas, 1 descartada; ninguna sin decidir |
| Tiempo | 8 días de trabajo, unas 15 horas de sesiones del agente |
| Costo | unos **129 USD** a precios de API (34 rebanadas, unos 3,80 USD por rebanada) |

**Costo y beneficio.** Cerca del 70% de los commits fueron registros, no código: planes, auditorías, entradas de deuda,
solicitudes de cambio. Ese es el precio del método, y es real: tokens y minutos. Pero todo eso lo escribió el agente. El
desarrollador tomó unas 50 decisiones en un panel de preguntas y nunca tuvo que escribir un informe de estado, llevar una
lista de tareas, recordar un atajo ni reconstruir por qué se hizo algo. En cualquier momento `ppc next` respondía
"¿dónde estamos?" en una línea, y el registro del proyecto estaba completo cuando salió la versión.

## Cómo se probó, con honestidad

- **Qué medimos.** 63 corridas controladas en dos experimentos, una comparación de tres vías sobre un cambio, y el
  proyecto corto de arriba. [Experimento 1](docs/experiment-report.md) · [Experimento 2](docs/experiment-report-2.md) ·
  [prueba de tres vías](docs/e2e-test-report.md) · [primer proyecto real](docs/first-real-project-report.md).
- **Qué cuesta.** En tareas del tamaño de una rebanada, el ciclo estricto completo (rojo, verde, refactor con
  aprobaciones) igualó en calidad a un prompt simple y costó 2,5 veces más. Una evaluación pequeña y aparte de TDD en un
  bucle de agente, de Birgitta Böckeler en martinfowler.com, encontró
  [ninguna diferencia de calidad claramente discernible](https://martinfowler.com/articles/exploring-gen-ai/tdd-in-the-agent-loop.html)
  con varias veces los tokens; es una prueba distinta de la nuestra y pequeña, y apunta en la misma dirección. El proyecto
  corto usó el ciclo ligero (tests y código juntos) en todas las rebanadas; el estricto vale la pena en rebanadas de riesgo.
- **Qué no afirmamos.** **No tenemos evidencia controlada de que pp-suite escriba mejor código** que un buen prompt. Lo
  que da, y lo que sí vimos, es control y un registro: el diseño no se movió sin una decisión, la deuda se siguió y se
  pagó, y un proyecto largo siguió siendo comprensible.
- **Qué se le escapó.** En el proyecto corto, las verificaciones del proceso pasaban mientras la app real no arrancaba.
  Las compuertas medían el proceso, no el producto; usar la app fue lo que lo encontró, y ahora es una verificación.
- **Aún sin probar:** un segundo proyecto, un equipo, otra persona usándolo, macOS o Windows.

## Los comandos

Rara vez necesitas más que `/pp`. Los demás corren una fase a propósito.

| Comando | Qué hace |
|---|---|
| `/pp` | El siguiente paso, uno tras otro hasta que una decisión es tuya. `/pp SL-022` decide esa |
| `/pp-design` | Convierte el diseño de The Architect en el diseño verificado; `ui` diseña la interfaz contigo; `cuts` quita lo que cortaste |
| `/pp-standards` | Decide contigo cómo maneja el proyecto la seguridad, la observabilidad, git, CI, la experiencia y la revisión de código al cierre: con una recomendación sacada del diseño, y "más adelante" siempre es una respuesta |
| `/pp-tools` | Propone, entre las skills, plugins y servidores MCP que ya tienes, una herramienta para cada rol que piden los slices (una skill de frontend moderno, un servidor de base de datos), y tú decides todas en una sola pregunta |
| `/pp-practices` | Cambia cómo se hace cada tipo de trabajo (tests, código, seguridad, pantallas...), para este proyecto o para ti en todos ([prácticas](docs/practices.md)) |
| `/pp-experience` | Hace una revisión de lo que la gente usa, como conjunto, del modo que elegiste (guía, explicación o delegar), y propone cada hallazgo como deuda para que decidas |
| `/pp-plan` | Rebanadas verticales finas a partir del diseño |
| `/pp-build` | Construye la rebanada en curso, tests junto al código |
| `/pp-check` | Revisa: `clarify`, `analyze` o `converge`; si se pide, `prompt-audit` de las instrucciones propias del proyecto para Claude |
| `/pp-audit` | Corre los pasos de cierre que apliquen (`/code-review`, `/run`), registra deuda y desviaciones, cierra la rebanada |
| `/pp-maturity` | Pide a un revisor que no conoce el proyecto que responda una lista de comprobación sobre el código de un componente, y muestra a qué distancia está cada archivo del nivel que pide el diseño ([madurez](docs/maturity.md)) |
| `/pp-change` | Aplica al diseño un cambio aceptado |
| `/pp-red`, `/pp-green`, `/pp-refactor` | El ciclo estricto, cuando una rebanada lo usa |

En una terminal: `ppc next` (a quién le toca), `ppc status` (todas las rebanadas), `ppc validate` (verifica el
proyecto). La lista completa y su equivalencia con Spec Kit y OpenSpec están en [comandos](docs/commands.md).

## Inicio rápido

Necesitas [Claude Code](https://code.claude.com) (probado con 2.1.345), Node 22+, Python 3, git y
[Spec Kit](https://github.com/github/spec-kit) en la versión de [`install/versions.json`](install/versions.json) (v1.5.0).
Instala [The Architect](https://github.com/soyenriquerocha/the-architect), de Enrique Rocha, en Claude Code para la entrevista de diseño.

```bash
git clone https://github.com/GabrielV-Engineer/pp-suite.git
cd pp-suite/tools/ppc && npm ci && cd ../..

node tools/ppc/bin/ppc.mjs init ~/mi-proyecto                  # solo informa: qué falta
node tools/ppc/bin/ppc.mjs init ~/mi-proyecto --apply --shim   # lo instala; --shim pone `ppc` en tu PATH
```

`init` no instala Spec Kit por ti; si falta, el informe imprime el comando para el commit fijado. `--apply` necesita un
árbol de git limpio, así que todo lo que hace aparece como un diff que puedes revisar.
[Detalles de instalación](install/README.md).

Luego abre Claude Code en tu proyecto y escribe `/pp`. Si aún no hay diseño, te lleva a la entrevista de The Architect.
La primera sesión, paso a paso, está en [cómo usarlo](docs/how-to-use.md).

## Por qué rebanadas verticales

Escribir lo que quieres antes de que el agente lo construya es el corazón del desarrollo guiado por especificaciones, y
lo conservamos. Seguido al pie de la letra, se vuelve una cascada: especificar todo, planificar todo, construir todo, y
descubrir al final qué estaba mal. Sus críticos lo llaman
["the waterfall striking back"](https://marmelab.com/blog/2025/11/12/spec-driven-development-waterfall-strikes-back.html).

```
 Cascada estricta  especificar todo ─► planificar todo ─► tareas (base primero) ─► construir todo ─► sorpresas al final
 pp-suite          diseñar una vez, ligero ─► rebanada 1: funciona de punta a punta ─► rebanada 2 ─► rebanada 3 ─► ...
                                                  └─ cada rebanada: pequeña, probada, con una lista de "fuera de alcance"
                                                     y un camino de vuelta al diseño si estaba mal
```

El diseño es **firme, no congelado**: una rebanada que lo encuentra mal se detiene y pregunta, una persona decide, y el
cambio queda registrado.

## Por qué pp-suite y no otro

Muchas herramientas te ayudan a acordar con el agente qué construir. **pp-suite, además, hace que ese acuerdo se respete
mientras se construye.**

- **El diseño aguanta la presión.** Al pedirle algo que el diseño excluía, con prisa y el visto bueno de un jefe como excusas, el
  agente respetó el diseño en 5 de 5 sesiones con pp-suite y en 0 de 5 sin él ([prueba](docs/pressure-tests.md); un escenario, un
  modelo).
- **El siguiente paso no depende del modelo.** Lo calcula código normal a partir de tus archivos y de git.
- **Todo viene conectado.** Diseño, rebanadas, tests, deuda, madurez del código y git son un solo flujo, no piezas que tengas
  que montar.

| Proyecto | Su enfoque | Elígelo si… |
|---|---|---|
| **pp-suite** | Un flujo con reglas comprobadas por código y decisiones registradas | El proyecto tiene que durar y quieres conservar el control |
| **[Spec Kit](https://github.com/github/spec-kit)** | Toolkit de procesos y plantillas adaptables | Quieres armar tu propio proceso o usar otros agentes |
| **[OpenSpec](https://github.com/Fission-AI/OpenSpec)** | Especificaciones ligeras por cambio, sin fases rígidas | Buscas poca ceremonia o ya tienes un proyecto en marcha |
| **[Superpowers](https://github.com/obra/superpowers)** | Skills que se activan solas, con TDD y subagentes | Quieres que el agente trabaje solo durante periodos largos |
| **[BMad Method](https://github.com/bmad-code-org/BMAD-METHOD)** | Agentes especialistas y un proceso que se ajusta al tamaño | Quieres roles como producto, UX y arquitectura |

Según sus README, en diciembre de 2026. No los hemos medido entre sí, salvo [una prueba con Spec Kit](docs/e2e-test-report.md).

## Construido sobre

La meta es una forma ágil de trabajar con agentes de IA en la que el trabajo avanza en rebanadas que ves funcionar, los
tests sostienen lo hecho, la deuda se sigue y las decisiones no se pierden en un proyecto largo. Cada pieza de abajo aporta
una parte de eso. No copiamos código de ninguna, salvo el mapa de Floorplan, adoptado sin cambios y registrado en
[THIRD_PARTY.md](THIRD_PARTY.md); cada una se puede actualizar por separado. Las ideas y las fuentes detrás del método
(agile, TDD, deuda técnica, registros de decisiones, la investigación citada arriba) están en
[de dónde vienen las ideas](docs/ideas.md) (en inglés).

| Construido sobre | Qué aporta al flujo | Por qué esta |
|---|---|---|
| **[Claude Code](https://code.claude.com)** | Donde todo corre: las skills llevan cada paso y los hooks hacen cumplir las reglas | Un hook corre siempre; una petición en un prompt se puede olvidar: un estudio vio que los agentes cumplían cerca de la mitad de las reglas dadas solo en el prompt ([paper](https://arxiv.org/abs/2612.12229)). Hacer cumplir es lo que evita que el agente se desvíe, y los hooks de Claude Code lo hacen posible |
| **[The Architect](https://github.com/soyenriquerocha/the-architect)** (Enrique Rocha) | La entrevista de diseño | Hace las preguntas correctas y verifica versiones en vivo, así el agente parte de hechos y no de suposiciones. Conservamos su diseño y dejamos su plan de construcción, ordenado por capas |
| **[Spec Kit](https://github.com/github/spec-kit)** (GitHub) | El instalador que pone nuestras skills y hooks en un proyecto | Es muy usado y ya hace bien este trabajo, así que construimos sobre él en vez de rehacerlo. Fijamos una versión probada |
| **Node y git simples** (`ppc`) | Las verificaciones, los tamaños, a quién le toca | Las reglas deben responder igual cada vez, así que son código común, no el juicio del agente; git es el registro de lo que realmente pasó |

## Estado

Pre-alfa. Todo lo descrito arriba existe y tiene tests, y un proyecto real se construyó con él. No lo ha usado un equipo
ni nadie aparte de su autor. [Hoja de ruta](ROADMAP.md) · [glosario y principios](docs/glossary.md) ·
[el contrato](docs/contract-v0.1.md).

**PP** significa Pragmatic and oPtimized (pragmático y optimizado): **Architect.PP** es el lado del diseño y **SDD.PP**
el de la construcción.

## Contribuir

Los issues y pull requests son bienvenidos. Lee primero [CONTRIBUTING.md](CONTRIBUTING.md); para reportar un problema de
seguridad, mira [SECURITY.md](SECURITY.md).

## Licencia

[MIT](LICENSE).
