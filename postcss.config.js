import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";
import autoDark from "./postcss-auto-dark.js";

export default {
  plugins: [
    tailwindcss(),
    autoprefixer(),
    // Hojas marcadas con /* @auto-dark */: su versión de modo noche se genera sola (ver el archivo).
    autoDark(),
  ],
};
