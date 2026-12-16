const number = (value: string) => parseFloat(value) || 0;

export function pageTableContext(frame: HTMLElement) {
  const scope = frame.closest<HTMLElement>("[data-paging-region]");
  if (!scope) return;
  let owner = frame.parentElement;
  while (owner && !/(auto|scroll|overlay)/.test(getComputedStyle(owner).overflowY))
    owner = owner.parentElement;
  if (!owner) return;
  return { scope, owner, footer: scope.querySelector<HTMLElement>(".table-footer") };
}

export function pageTableMaximumHeight(
  frame: HTMLElement,
  viewport: "visual" | "layout" = "visual",
) {
  const context = pageTableContext(frame);
  if (!context?.footer || !context.owner.clientHeight) return;
  const { scope, owner, footer } = context,
    ownerBox = owner.getBoundingClientRect(),
    ownerCSS = getComputedStyle(owner),
    frameCSS = getComputedStyle(frame),
    footerCSS = getComputedStyle(footer),
    visibleBottom =
      viewport === "layout"
        ? document.documentElement.clientHeight || window.innerHeight
        : window.visualViewport
          ? window.visualViewport.offsetTop + window.visualViewport.height
          : window.innerHeight,
    ownerTop = ownerBox.top + (viewport === "layout" ? window.scrollY : 0),
    height = Math.min(
      owner.clientHeight,
      ownerBox.height - number(ownerCSS.borderTopWidth) - number(ownerCSS.borderBottomWidth),
      visibleBottom - ownerTop - owner.clientTop,
    ),
    top =
      frame.getBoundingClientRect().top -
      number(frame.style.getPropertyValue("--table-viewport-pixel-offset-y")) -
      ownerBox.top -
      owner.clientTop +
      owner.scrollTop;
  let tail =
    footer.getBoundingClientRect().height +
    number(footerCSS.marginTop) +
    number(footerCSS.marginBottom) +
    number(frameCSS.marginBottom);
  // Reserve only flow insets, not a busy wrapper's retained min-height.
  for (
    let parent = frame.parentElement;
    parent && parent !== scope;
    parent = parent.parentElement
  ) {
    const css = getComputedStyle(parent);
    tail += number(css.paddingBottom) + number(css.borderBottomWidth) + number(css.marginBottom);
  }
  for (
    let parent: HTMLElement | null = scope;
    parent && parent !== owner;
    parent = parent.parentElement
  ) {
    const css = getComputedStyle(parent);
    tail += number(css.paddingBottom) + number(css.borderBottomWidth) + number(css.marginBottom);
  }
  return Math.max(0, height - top - tail - number(ownerCSS.paddingBottom));
}
