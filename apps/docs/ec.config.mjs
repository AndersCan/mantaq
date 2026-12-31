import { h, select } from "@astrojs/starlight/expressive-code/hast";
import { defineEcConfig, definePlugin } from "@astrojs/starlight/expressive-code";

// A code line is a div with no line break after it, so a reader that takes the page as text joins
// the lines: `--template vanilla-tscd my-app`. A span that is not drawn ends each line. `hidden`
// makes the llms.txt conversion skip it, which breaks lines at each div itself. The style hides it
// in a browser: Expressive Code's CSS reset overrides `hidden`, and `innerText` then has two breaks.
const lineBreaks = definePlugin({
  name: "line-breaks",
  hooks: {
    postprocessRenderedLine: ({ codeBlock, lineIndex, line, renderData }) => {
      const code = select(".code", renderData.lineAst);
      // Expressive Code draws an empty line with a line break, which that conversion adds to its own.
      // The span is where it puts the `+` or `-` of an added or removed line.
      if (line.text === "" && code) code.children = [h("span", " ")];
      if (lineIndex === codeBlock.getLines().length - 1) return;
      code?.children.push(h("span", { hidden: true, style: "display:none!important" }, "\n"));
    },
  },
});

export default defineEcConfig({
  plugins: [lineBreaks],
  // Highlighted and added lines are pink; deleted lines keep the default.
  styleOverrides: {
    textMarkers: {
      insBackground: "color-mix(in srgb, var(--mq-pink) 12%, transparent)",
      insBorderColor: "var(--mq-pink)",
      insDiffIndicatorColor: "var(--mq-pink)",
    },
  },
  // Starlight writes its own mark colours into each theme, so set ours after it.
  // Light themes use a 12% wash to keep text at 4.5:1 contrast.
  customizeTheme: (theme) => {
    const wash = theme.type === "light" ? 12 : 18;
    theme.styleOverrides.textMarkers = {
      ...theme.styleOverrides.textMarkers,
      markBackground: `color-mix(in srgb, var(--mq-pink) ${wash}%, transparent)`,
      markBorderColor: "var(--mq-pink)",
    };
    return theme;
  },
});
