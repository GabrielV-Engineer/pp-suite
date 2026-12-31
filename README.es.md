# pp-suite

### Suite pragmática y optimizada para el desarrollo guiado por especificaciones con IA

[![ci](https://github.com/GabrielV-Engineer/pp-suite/actions/workflows/ci.yml/badge.svg)](https://github.com/GabrielV-Engineer/pp-suite/actions/workflows/ci.yml)
[![Licencia: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![estado: pre-alfa](https://img.shields.io/badge/status-pre--alpha-orange.svg)

[Read in English →](README.md)

**Construye con IA. Conserva el volante.**

Los agentes de IA escriben código rápido. Lo que falla no es la primera hora, es la segunda semana: el diseño se ha desviado, los
atajos se han olvidado y nadie recuerda por qué.

**pp-suite ataca ese problema: es un framework de código abierto para construir con Claude Code proyectos que duren.** Une
desarrollo guiado por especificaciones (SDD), rebanadas verticales y tests, con TDD estricto cuando lo necesitas, en un solo flujo
que te acompaña durante todo el proyecto.

Diseña tu idea en una entrevista guiada y después escribe `/pp`. El agente planifica, construye y revisa en pasos pequeños, y te
pregunta cuando una decisión es tuya.

- **El diseño sigue siendo tuyo.** No cambia sin tu decisión.
- **Siempre sabes dónde estás.** Un comando dice qué sigue y a quién le toca.
- **Nada se pierde.** Las decisiones, los atajos y sus motivos quedan en tu repositorio.

> Solo para Claude Code. Pre-alfa: un proyecto real construido hasta ahora, por su autor.

[Inicio rápido](#inicio-rápido) · [Cómo usarlo](docs/how-to-use.md) · [Cómo funciona](docs/how-it-works.md) · [Comandos](docs/commands.md) (en inglés)

## Míralo funcionar

**El registro de la tienda iba a dejar al descubierto los pedidos de sus clientes.** Guardaba la dirección completa de cada pedido, y
quien la tuviera podía abrirlo y ver el email del comprador. El dueño lo vio al leer los tests, antes de que hubiera código, y lo dijo.
El agente no puso un parche sin más; preguntó:

<p align="center">
  <img src="docs/images/ask-panel.es.png" width="720" alt="Claude Code pregunta si se cambia el diseño para mostrar solo los 6 primeros caracteres del código de un pedido. Las opciones son: sí, aceptarlo; no, rechazarlo; todavía no.">
</p>

Aceptas, y la regla pasa a formar parte del diseño:

```diff
-revision: 5
+revision: 6
+- In both of those lines, the code in a `/pay/` or `/orders/` address is cut to its first 6 characters
+  (`GET /orders/3fa9c1 200`): the whole code is what protects the order.
```

**Después, la revisión encontró lo que a todos se les había pasado.** Al cerrar esa rebanada (una pieza pequeña que funciona de
principio a fin), vio que una dirección mal escrita seguía mostrando el código completo. El agente lo anotó, preguntó, y la siguiente
rebanada lo arregló.

**¿Vuelves después de dos semanas?** `ppc next` dice qué sigue y a quién le toca, a partir de tus archivos y de git, no del chat:

<p align="center">
  <img src="docs/images/how-next.png" width="760" alt="La salida de ppc next en una terminal: el siguiente paso, a quién le toca, el comando exacto y qué rebanadas están bloqueadas.">
</p>

*Capturas reales de un proyecto ficticio; el papel del dueño se interpretó para la demo.*

## Los problemas que ataca

Si programas con IA, seguramente ya conoces alguno. Ninguno trata de escribir código, sino de no perder el control sobre él.

| Lo que te pasa | Lo que dicen los expertos | Lo que hace pp-suite |
|---|---|---|
| **Explicas en cada prompt cómo trabajar**, y el agente se lo salta igual | Un hook se aplica «siempre, sin importar lo que el modelo haya decidido» ([documentación de Claude Code](https://code.claude.com/docs/en/best-practices)) | Tu forma de trabajar vive en el proyecto, y los hooks y el código sostienen las reglas clave |
| **Cada sesión empieza de cero** y rompe lo que otra arregló | La clave fue «encontrar una forma de que los agentes entiendan rápido el estado del trabajo al empezar con una ventana de contexto nueva» ([Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)) | El estado vive en archivos y en git, y cada arreglo parte de un test |
| **Pides una cosa y te hace diez** | Trabajar en una función a la vez fue «crítico para frenar la tendencia del agente a hacer demasiado de golpe» ([Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)) | Una rebanada a la vez, con una lista de lo que no hace |
| **Parece listo, y entonces aparecen los bugs y la deuda** | Un agente podía «ver que había avances y dar el trabajo por terminado» ([Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)) | Cada rebanada se cierra con una auditoría, y lo pendiente espera tu decisión |
| **Hay más código del que puedes revisar** | Los desarrolladores con experiencia «conservan su capacidad de decisión en el diseño y la implementación» ([estudio](https://arxiv.org/abs/2512.14012)) | Rebanadas pequeñas, y las decisiones importantes llegan a ti |
| **O tantas especificaciones que revisarlas lleva más que programar** | «El tiempo de revisión se duplica» cuando la especificación ya contiene código ([Marmelab](https://marmelab.com/blog/2025/11/12/spec-driven-development-waterfall-strikes-back.html)) | Un diseño ligero, y algo funcionando desde la primera rebanada |

*Citas traducidas del inglés.*

## Inicio rápido

**1. Míralo antes de instalarlo.** Solo con git y Node 22+, mira qué dice pp-suite de un proyecto de ejemplo:

```bash
git clone https://github.com/GabrielV-Engineer/pp-suite.git
cd pp-suite/tools/ppc && npm ci && cd ../..
node tools/ppc/bin/ppc.mjs next examples/todo-app
```

**2. Prepara tu proyecto.** También necesitas [Claude Code](https://code.claude.com), Python 3,
[Spec Kit](https://github.com/github/spec-kit) v1.5.0 y [The Architect](https://github.com/soyenriquerocha/the-architect), que hace
la entrevista de diseño.

```bash
node tools/ppc/bin/ppc.mjs init ~/mi-proyecto                  # solo informa de lo que falta
node tools/ppc/bin/ppc.mjs init ~/mi-proyecto --apply --shim   # lo prepara y pone `ppc` en tu PATH
```

Si falta Spec Kit, el informe te da el comando para instalarlo. Haz commit de tus cambios antes de `--apply`, para poder revisar
todo lo que añade.

**3. Empieza.** Abre Claude Code en tu proyecto y escribe **`/pp`**. Si aún no hay diseño, te lleva a la entrevista.

La primera sesión, paso a paso, está en [cómo usarlo](docs/how-to-use.md); las versiones y los detalles, en
[instalación](install/README.md).

## Cómo funciona

```mermaid
flowchart LR
    A[Tu idea] --> B[Entrevista<br/>de diseño]
    B --> C{Tú apruebas}
    C --> D[Construye<br/>una rebanada]
    D --> E[Auditoría]
    E --> F{Tú decides<br/>la deuda}
    F -->|siguiente rebanada| C
    D -.->|el diseño está mal| G{Tú decides<br/>el cambio}
    G -.-> D
```

Una **rebanada vertical** cruza todo lo que necesita, de la interfaz a la base de datos, y funciona de principio a fin. También dice
lo que *no* hace. El plan *son* las rebanadas, así que no caduca en un documento aparte.

**El diseño es firme, no está congelado.** Marca qué posee cada parte y de qué puede depender: un frontend que depende directamente de
la base de datos es un error de diseño. Si una rebanada descubre que el diseño está mal, el agente para, tú decides y el cambio queda
registrado.

- **Ningún modelo decide qué sigue.** Lo hace `ppc`, con código normal, a partir de tus archivos y de git.
- **Los hooks** impiden que el agente edite el diseño durante una rebanada o apruebe algo por ti.

Es una barandilla, no una barrera de seguridad, y algunas reglas todavía dependen del criterio del agente.
[Qué impone cada regla](docs/enforcement.md) dice cuáles.

| Paso | Tú | El agente |
|---|---|---|
| **Diseño** | Respondes a la entrevista y decides qué se queda de lo que añadió | Investiga y propone el diseño completo |
| **Plan** | Apruebas cada rebanada antes de que empiece | Divide el diseño en rebanadas finas |
| **Construcción** | Nada, salvo que el diseño resulte estar mal | Escribe código y tests en commits pequeños |
| **Cierre** | Decides la deuda | Revisa el trabajo y anota lo que queda abierto |

## Lo que tienes a la vista

**`/pp` lleva todo el flujo.** Da el siguiente paso, te trae cada decisión y sigue. Los comandos de abajo son para cuando quieras
mirar por tu cuenta:

| Tienes el control de | Qué significa | Dónde lo ves |
|---|---|---|
| **Interfaz** | Apruebas un mockup por pantalla antes de que se construya | `/pp-design ui` |
| **Seguridad y observabilidad** | Eliges el nivel, y cada rebanada a la que aplica responde por él al cerrar | `ppc standards` |
| **Avance** | Qué sigue y a quién le toca | `ppc next` |
| **Cada rebanada** | Qué hace, qué no hace y qué archivos cambió | `ppc show SL-002` |
| **Bugs y deuda técnica** | Tú decides qué deuda se paga, se acepta o se descarta, y cada arreglo parte de un test que reproduce el fallo | `ppc overview` |
| **Madurez del código** | Qué archivos siguen siendo un prototipo y cuáles están listos para producción | `ppc maturity` |
| **Lanzamiento** | Qué falta resolver antes de producción y qué no puede comprobar pp-suite | `ppc release-check` |

Entonces, ¿puede abrir la tienda de entradas? Sus funciones están terminadas, pero no todo está resuelto:

<p align="center">
  <img src="docs/images/how-release-check.png" width="760" alt="La salida de ppc release-check en una terminal: funciones, bugs, deuda técnica, tests y contrato pasan; queda por resolver la madurez del código.">
</p>

## Hazlo tuyo

**Dilo una vez, no en cada prompt.** pp-suite funciona con sus valores por defecto desde el primer día, y tú cambias lo que no encaje:

- **Tu forma de trabajar.** Di «quiero primero los tests de integración» y elige si vale para esta vez, para este proyecto o para
  todos los tuyos ([prácticas](docs/practices.md)).
- **Tus herramientas.** Elige una vez qué skill, plugin o servidor MCP hace cada trabajo, y al agente se le indica cuándo usarlo
  ([herramientas](docs/tools.md)).
- **Tu nivel de rigor.** Tests y código juntos para casi todo, o TDD estricto, con los tests que aprobaste bloqueados, para lo
  delicado.
- **Tu ritmo.** Ve rebanada por rebanada, con un chat limpio en cada una, o construye dos a la vez, cada una en su chat y su
  worktree de git. Tú eliges cuánto hace pp-suite: **manual** (por defecto: tú creas las carpetas y unes el trabajo), **asistido**
  (crea las carpetas y une lo cerrado; tú abres los chats) o **automático** (también lanza los chats, con un tope de gasto que
  pones tú). En los tres apruebas tú cada rebanada ([cómo se hace](docs/how-to-use.md#step-13-build-several-slices-at-once)).

## ¿Cuál te conviene?

Muchas herramientas te ayudan a acordar con el agente qué construir. **pp-suite además mantiene ese acuerdo mientras se construye.**
Al pedirle algo que el diseño descartaba, el agente respetó el diseño en 5 de 5 sesiones con pp-suite y en 0 de 5 sin él
([prueba](docs/pressure-tests.md); un escenario, un modelo).

| Proyecto | Elígelo si… |
|---|---|
| **pp-suite** | Tu proyecto tiene que durar y quieres que el diseño acordado se mantenga mientras se construye |
| **[Spec Kit](https://github.com/github/spec-kit)** | Quieres montar tu propio proceso o usar otros agentes |
| **[OpenSpec](https://github.com/Fission-AI/OpenSpec)** | Quieres poca ceremonia, o tu proyecto ya está en marcha |
| **[Superpowers](https://github.com/obra/superpowers)** | Quieres que el agente trabaje solo durante mucho rato |
| **[BMad Method](https://github.com/bmad-code-org/BMAD-METHOD)** | Quieres roles como producto, UX y arquitectura |

**Para un cambio pequeño y claro, un buen prompt es más barato.**

Según sus README, diciembre de 2026. No se han medido entre sí, salvo [una prueba con Spec Kit](docs/e2e-test-report.md).

## Pruébalo y cuéntame

pp-suite está en pre-alfa y hasta ahora solo lo he usado yo. Si lo pruebas,
[abre un issue](https://github.com/GabrielV-Engineer/pp-suite/issues) y cuéntame dónde te estorbó. Es lo que más ayuda ahora mismo.

## Más información

[Hoja de ruta](ROADMAP.md) · [Glosario](docs/glossary.md) · [De dónde vienen las ideas](docs/ideas.md) ·
[Código de terceros](THIRD_PARTY.md) · [Contribuir](CONTRIBUTING.md) · [Seguridad](SECURITY.md) (en inglés)

pp-suite se apoya en [Claude Code](https://code.claude.com), [The Architect](https://github.com/soyenriquerocha/the-architect), de
Enrique Rocha, y [Spec Kit](https://github.com/github/spec-kit), de GitHub.

Licencia [MIT](LICENSE).
