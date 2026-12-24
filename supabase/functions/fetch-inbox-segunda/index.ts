// Segunda tanda de lectura de buzones (segundo 30 de cada minuto). Es el mismo código que fetch-inbox;
// está aparte sólo para que corra en otro proceso, con su propio límite de CPU. La llama fetch-inbox.
// Al cambiar fetch-inbox hay que desplegar las dos.
import "../fetch-inbox/index.ts";
