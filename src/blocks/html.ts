// The − button, value box and + button for plusMinusControls(id, ...). Put it in
// an element with the "input-group" class.
export function plusMinusHtml(id: string, value: number): string {
  return `
    <button class="btn" id="${id}-minus" type="button" tabindex="-1">-</button>
    <input type="text" class="form-control" id="${id}-val" value="${value}" pattern="[0-9]*">
    <button class="btn" id="${id}-plus" type="button" tabindex="-1">+</button>`;
}

// An icon at the side of a block. `name` is a Bootstrap icon, without the "bi-".
export function controlIcon(name: string, hoverColor: string, onClick: () => void): HTMLElement {
  const icon = document.createElement("i");
  icon.classList.add("bi", `bi-${name}`, "bi-tiny", "block-control");
  icon.style.display = "inline-block";
  icon.setAttribute("hover-color", hoverColor);
  icon.addEventListener("click", onClick);
  return icon;
}

// Lets the user type a space in `input` without starting or stopping record/play.
export function keepSpaceKey(input: HTMLElement): void {
  input.addEventListener("keydown", (e) => {
    if (e.key === " ") e.stopPropagation();
  });
}
