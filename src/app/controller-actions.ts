import type { KeyboardLayout } from "../view/keyboard-diagram";
import { controllerDiagram } from "../view/controller-diagram";
import {
  buttonName,
  padStyle,
  standardShortcuts,
  type PadStyle,
} from "../input/presentation";
import { mapGamepad } from "../input/controls";
import { $, escape } from "./dom";
import {
  InputManager,
  channels,
  throttleButtonActions,
} from "../input/controls";
import { ownsKeyboard } from "../input/ui-focus";
import {
  ActionEdges,
  actionAvailable,
  actionNames,
  validActions,
  type ActionBindings,
  type Action,
} from "../input/actions";
export class ControllerActions {
  private edges = new ActionEdges();
  private id = "";
  private signature = "";
  bindings: ActionBindings = {};
  private pressedKeys = new Set<string>();
  private preference: PadStyle = "auto";
  private style = "generic";
  private standard = false;
  private visualSignature = "";
  constructor(
    private input: InputManager,
    private perform: (a: Action) => void,
  ) {
    window.addEventListener("keydown", (e) => {
      if (ownsKeyboard(e.target)) return;
      this.pressedKeys.add(e.code);
    });
    window.addEventListener("keyup", (e) => this.pressedKeys.delete(e.code));
    window.addEventListener("blur", () => this.pressedKeys.clear());
    document.addEventListener("visibilitychange", () =>
      this.pressedKeys.clear(),
    );
    $("controller-style").onchange = () => {
      this.preference = $<HTMLSelectElement>("controller-style")
        .value as PadStyle;
      try {
        localStorage.setItem(
          "rcforge.controller-style." + this.id,
          this.preference,
        );
      } catch {}
      this.signature = "";
    };
    $("vtol-radio-shortcuts").onclick = () => {
      const d = this.input.selected();
      if (
        !d ||
        d.axes.length < 5 ||
        channels.some((c) => this.input.profile.bindings[c].axis === 4)
      )
        return;
      for (const action of Object.keys(this.bindings) as Action[])
        if (["a4+", "a4-"].includes(this.bindings[action] ?? ""))
          delete this.bindings[action];
      this.bindings.vtolHover = "a4-";
      this.bindings.vtolCruise = "a4+";
      try {
        localStorage.setItem(
          "rcforge.actions." + d.id,
          JSON.stringify(this.bindings),
        );
        $("action-status").textContent =
          "CH5 mode switch saved. Cycle the switch once after connecting. Confirm raw channel order first.";
      } catch {
        $("action-status").textContent =
          "Mode switch assigned for this session; storage unavailable.";
      }
      this.signature = "";
    };
    $("standard-shortcuts").onclick = () => {
      if (!this.standard) return;
      this.bindings = { ...standardShortcuts };
      try {
        localStorage.setItem(
          "rcforge.actions." + this.id,
          JSON.stringify(this.bindings),
        );
      } catch {}
      this.signature = "";
      $("action-status").textContent = "Standard shortcuts applied.";
    };
  }
  update(enabled: boolean, keyboard: KeyboardLayout = {}) {
    const vtol = !!keyboard.vtol;
    const d = this.input.selected(),
      id = d?.id ?? "";
    if (id !== this.id) {
      this.id = id;
      this.bindings = {};
      try {
        const preference = localStorage.getItem(
          "rcforge.controller-style." + id,
        );
        this.preference = ["auto", "playstation", "xbox", "generic"].includes(
          preference ?? "",
        )
          ? (preference as PadStyle)
          : "auto";
        $<HTMLSelectElement>("controller-style").value = this.preference;
        const p = JSON.parse(
          localStorage.getItem("rcforge.actions." + id) ??
            JSON.stringify(d?.mapping === "standard" ? standardShortcuts : {}),
        );
        if (validActions(p)) this.bindings = p;
      } catch {}
      this.signature = "";
    }
    this.standard = d?.mapping === "standard";
    this.style = padStyle(this.preference, id);
    const kind = $<HTMLSelectElement>("flight-input-type").value;
    document.querySelector<HTMLElement>(
      ".controller-visual-panel",
    )!.dataset.controllerKind = kind;
    document
      .querySelector<HTMLElement>(".controller-visual-panel")!
      .classList.toggle("keyboard-selected", kind === "keyboard");
    document.querySelectorAll<SVGGElement>("[data-key-code]").forEach((key) => {
      key.classList.toggle(
        "pressed",
        kind === "keyboard" && this.pressedKeys.has(key.dataset.keyCode!),
      );
    });
    $("controller-style").toggleAttribute("disabled", kind !== "gamepad");
    $("standard-shortcuts").toggleAttribute(
      "disabled",
      !this.standard || kind !== "gamepad",
    );
    $("controller-identity").textContent =
      this.input.source === "keyboard"
        ? "Keyboard"
        : d
          ? `${kind === "transmitter" ? "RC transmitter" : kind === "joystick" ? "Flight stick" : this.style === "playstation" ? "PlayStation" : this.style === "xbox" ? "Xbox" : "Controller"} · ${d.id}`
          : "Preview only";
    const visualSignature = JSON.stringify([
      kind,
      this.style,
      this.standard,
      keyboard,
    ]);
    if (this.visualSignature !== visualSignature) {
      this.visualSignature = visualSignature;
      for (const id of [
        "setup-controller-diagram",
        "flight-controller-diagram",
      ])
        $(id).innerHTML = controllerDiagram(
          kind,
          this.style,
          this.standard || !d,
          keyboard,
        );
      const turnLabel = $("keyboard-turn-label");
      turnLabel.textContent =
        keyboard.turnAxis === "yaw"
          ? "Rudder left / right"
          : "Roll left / right";
      $("keyboard-yaw-guide").hidden = keyboard.yaw === false;
      $("keyboard-aircraft-note").textContent =
        keyboard.turnAxis === "yaw"
          ? "Rudder-only aircraft · ← / → or Q / E steer. No ailerons installed."
          : keyboard.yaw === false
            ? "Arrow keys pitch and roll. This aircraft has no yaw control."
            : "Arrow keys pitch and roll · Q / E yaw.";
    }
    document
      .querySelectorAll<SVGGElement>("[data-pad-button]")
      .forEach((e) =>
        e.classList.toggle(
          "pressed",
          this.input.source === "controller" &&
            (d?.buttons[Number(e.dataset.padButton)]?.value ?? 0) > 0.5,
        ),
      );
    for (const id of ["setup-controller-diagram", "flight-controller-diagram"])
      $(id).classList.toggle("device-offline", kind !== "keyboard" && !d);
    document
      .querySelectorAll<SVGGElement>("[data-joystick-live]")
      .forEach((e) =>
        e.setAttribute(
          "transform",
          `translate(${(d?.axes[0] ?? 0) * 12} ${(d?.axes[1] ?? 0) * 12})`,
        ),
      );
    const mapped = d
      ? mapGamepad(d.axes, this.input.profile)
      : { yaw: 0, throttle: 0.5, roll: 0, pitch: 0 };
    document.querySelectorAll<SVGGElement>("[data-pad-stick]").forEach((e) => {
      const i = Number(e.dataset.padStick),
        rc = kind === "transmitter";
      const x = Number(e.dataset.stickX),
        y = Number(e.dataset.stickY);
      const dx = rc ? (i ? mapped.roll : mapped.yaw) : (d?.axes[i * 2] ?? 0);
      const dy = rc
        ? i
          ? mapped.pitch
          : 1 - mapped.throttle * 2
        : (d?.axes[i * 2 + 1] ?? 0);
      e.setAttribute("transform", `translate(${x + dx * 12} ${y + dy * 12})`);
    });
    const legend =
      this.input.source === "keyboard"
        ? "<span><kbd>Enter</kbd> Start</span><span><kbd>P</kbd> Pause</span><span><kbd>R</kbd> Restart</span>" +
          (vtol
            ? "<span><kbd>T</kbd> VTOL mode</span><span><kbd>H</kbd> Hover throttle 50%</span><span><kbd>B</kbd> VTOL assistance</span>"
            : "<span><kbd>V</kbd> Camera</span><span><kbd>C</kbd> Control response</span>")
        : !d
          ? '<div class="shortcut-empty"><strong>Flight shortcuts</strong><p>Connect hardware to see your button bindings.</p></div>'
          : (
              [
                "toggle",
                "reset",
                "camera",
                "response",
                "vtolMode",
                "vtolAssistance",
                "settings",
              ] as Action[]
            )
              .filter((a) => actionAvailable(a, vtol))
              .map(
                (a) =>
                  `<span data-shortcut-action="${a}"><b>${escape(this.hint(a) || "Unassigned")}</b> ${actionNames[a]}</span>`,
              )
              .join("");
    for (const id of ["setup-shortcut-legend", "flight-shortcut-legend"])
      if ($(id).innerHTML !== legend) $(id).innerHTML = legend;
    document
      .querySelectorAll<HTMLElement>("[data-shortcut-action]")
      .forEach((e) => {
        const binding = this.bindings[e.dataset.shortcutAction as Action];
        e.classList.toggle(
          "pressed",
          !!d &&
            this.input.source === "controller" &&
            !!binding?.startsWith("b") &&
            (d.buttons[Number(binding.slice(1))]?.value ?? 0) > 0.5,
        );
      });
    const occupied = channels
        .filter((c) => c !== "throttle" || !this.input.profile.throttleButtons)
        .map((c) => this.input.profile.bindings[c].axis),
      occupiedButtons = throttleButtonActions
        .map((action) => this.input.profile.throttleButtons?.[action])
        .filter((index): index is number => typeof index === "number");
    if (d?.mapping === "Arduino USB") occupied.push(5); // CH6 is the firmware RUN guard.
    const radio = vtol && kind === "transmitter" && !!d && d.axes.length >= 5;
    $("vtol-radio-shortcuts").hidden = !radio;
    $("vtol-radio-shortcuts-note").hidden = !radio;
    $("vtol-radio-shortcuts").toggleAttribute("disabled", occupied.includes(4));
    const signature = JSON.stringify([
      id,
      d?.buttons.length,
      d?.axes.length,
      occupied,
      occupiedButtons,
      this.style,
      this.standard,
      this.input.source,
      vtol,
    ]);
    if (signature !== this.signature) {
      this.signature = signature;
      $("controller-actions").innerHTML = Object.entries(actionNames)
        .filter(([action]) => actionAvailable(action, vtol))
        .map(
          ([action, label]) =>
            `<label>${label}<select data-action="${action}" ${!d || this.input.source === "keyboard" ? "disabled" : ""}><option value="none">Unassigned</option>${d?.buttons.map((_, i) => (occupiedButtons.includes(i) ? "" : `<option value="b${i}">${escape(buttonName(i, this.style, this.standard))}</option>`)).join("") ?? ""}${d?.axes.flatMap((_, i) => (occupied.includes(i) ? [] : [`<option value="a${i}+">Axis ${i + 1} high</option>`, `<option value="a${i}-">Axis ${i + 1} low</option>`])).join("") ?? ""}</select></label>`,
        )
        .join("");
      document
        .querySelectorAll<HTMLSelectElement>("[data-action]")
        .forEach((select) => {
          const a = select.dataset.action as Action;
          select.value = this.bindings[a] ?? "none";
          select.onchange = () => {
            for (const key of Object.keys(this.bindings) as Action[])
              if (this.bindings[key] === select.value)
                this.bindings[key] = "none";
            this.bindings[a] = select.value;
            try {
              localStorage.setItem(
                "rcforge.actions." + id,
                JSON.stringify(this.bindings),
              );
              $("action-status").textContent = "Shortcuts saved.";
            } catch {
              $("action-status").textContent =
                "Storage unavailable; shortcuts last for this session.";
            }
            this.signature = "";
          };
        });
    }
    $("action-signals").textContent = d
      ? `Pressed: ${
          d.buttons
            .map((b, i) =>
              b.value > 0.5 ? buttonName(i, this.style, this.standard) : null,
            )
            .filter(Boolean)
            .join(", ") || "—"
        }`
      : "Connect a controller to assign shortcuts.";
    const safeBindings = Object.fromEntries(
      Object.entries(this.bindings).filter(
        ([action, v]) =>
          actionAvailable(action, vtol) &&
          (!v.startsWith("b") ||
            !occupiedButtons.includes(Number(v.slice(1)))) &&
          (!v.startsWith("a") || !occupied.includes(Number(v.slice(1, -1)))),
      ),
    ) as ActionBindings;
    for (const action of this.edges.read(
      id,
      safeBindings,
      d?.buttons ?? [],
      d?.axes ?? [],
      enabled && !!d && this.input.source === "controller",
    ))
      this.perform(action);
  }
  hint(action: Action) {
    const b = this.bindings[action];
    return !b || b === "none"
      ? ""
      : b.startsWith("b")
        ? buttonName(Number(b.slice(1)), this.style, this.standard)
        : `Axis ${Number(b.slice(1, -1)) + 1} ${b.endsWith("+") ? "↑" : "↓"}`;
  }
}
/** Visible controls can be traversed using explicitly assigned controller shortcuts. */
export function navigateSetting(action: Action) {
  // Native modal dialogs make the rest of the document inert, even though
  // those controls still have layout rectangles.
  const scope = document.querySelector("dialog[open]") ?? document;
  const controls = Array.from(
    scope.querySelectorAll<HTMLElement>("button,input,select,summary,a[href]"),
  ).filter(
    (e) =>
      e.getClientRects().length &&
      !e.closest("[hidden],[inert]") &&
      !e.matches(":disabled") &&
      (e.tabIndex >= 0 || e.getAttribute("role") === "tab"),
  );
  const current = document.activeElement as HTMLElement,
    index = controls.indexOf(current);
  if (!controls.length) return;
  if (action === "next" || action === "previous") {
    controls[
      index < 0
        ? action === "next"
          ? 0
          : controls.length - 1
        : (index + (action === "next" ? 1 : -1) + controls.length) %
          controls.length
    ]?.focus();
    return;
  }
  if (index < 0) {
    controls[0]?.focus();
    return;
  }
  if (action === "activate") {
    if (current instanceof HTMLSelectElement) {
      current.focus();
    } else current?.click();
    return;
  }
  if (action !== "increase" && action !== "decrease") return;
  const direction = action === "increase" ? 1 : -1;
  if (current instanceof HTMLSelectElement) {
    for (
      let i = current.selectedIndex + direction;
      i >= 0 && i < current.options.length;
      i += direction
    ) {
      const option = current.options[i]!;
      if (option.hidden || option.matches(":disabled")) continue;
      current.selectedIndex = i;
      current.dispatchEvent(new Event("change", { bubbles: true }));
      break;
    }
  }
  if (
    current instanceof HTMLInputElement &&
    ["range", "number"].includes(current.type) &&
    !current.readOnly
  ) {
    const previous = current.value;
    direction > 0 ? current.stepUp() : current.stepDown();
    if (current.value === previous) return;
    current.dispatchEvent(new Event("input", { bubbles: true }));
    current.dispatchEvent(new Event("change", { bubbles: true }));
  }
}
