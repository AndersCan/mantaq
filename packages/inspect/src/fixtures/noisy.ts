/** A machine file that prints as it loads, as an app's module may: `mantaq-viz` keeps the print out of its document. */
export { retry } from "./retry.ts";

function main(): void {
  console.log("noisy: loaded");
}

main();
