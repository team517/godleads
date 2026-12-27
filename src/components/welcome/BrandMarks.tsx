/* Marcas de los canales por los que alguien puede habernos encontrado. Dibujadas a mano en SVG
   para que pesen nada y se vean nítidas a cualquier tamaño. */

/** Llenan su caja (.bv-m): se usan pequeñas en la lista y grandes en el panel. */
const S = "block h-full w-full";

function OpenAiMark() {
  return (
    <svg viewBox="0 0 24 24" className={S} aria-hidden="true">
      <path fill="#000" d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z" />
    </svg>
  );
}

function LinkedInMark() {
  return (
    <svg viewBox="0 0 24 24" className={S} aria-hidden="true">
      <rect width="24" height="24" rx="5" fill="#0A66C2" />
      <circle cx="6.6" cy="6.6" r="1.7" fill="#fff" />
      <rect x="5.2" y="9.4" width="2.9" height="9" rx=".5" fill="#fff" />
      <path d="M10.4 9.4h2.8v1.3c.5-.9 1.5-1.5 2.9-1.5 2.2 0 3.4 1.4 3.4 4v5.2h-2.9v-4.7c0-1.3-.5-2-1.6-2-1 0-1.7.7-1.7 2v4.7h-2.9z" fill="#fff" />
    </svg>
  );
}

function InstagramMark() {
  return (
    <svg viewBox="0 0 24 24" className={S} aria-hidden="true">
      <defs>
        <linearGradient id="ig" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#FEDA75" />
          <stop offset=".35" stopColor="#FA7E1E" />
          <stop offset=".65" stopColor="#D62976" />
          <stop offset="1" stopColor="#962FBF" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6.5" fill="url(#ig)" />
      <rect x="5" y="5" width="14" height="14" rx="4.4" fill="none" stroke="#fff" strokeWidth="1.7" />
      <circle cx="12" cy="12" r="3.3" fill="none" stroke="#fff" strokeWidth="1.7" />
      <circle cx="16.4" cy="7.7" r="1" fill="#fff" />
    </svg>
  );
}

function FacebookMark() {
  return (
    <svg viewBox="0 0 24 24" className={S} aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#1877F2" />
      <path d="M15.3 12.6h-2.2V20h-3v-7.4H8.4v-2.6h1.7V8.6c0-2.2 1.1-3.5 3.6-3.5h2v2.6h-1.3c-.9 0-1.3.4-1.3 1.2v1.1h2.6z" fill="#fff" />
    </svg>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className={S} aria-hidden="true">
      <path fill="#4285F4" d="M23 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.2a5.3 5.3 0 0 1-2.3 3.5v2.9h3.7c2.2-2 3.4-5 3.4-8.6z" />
      <path fill="#34A853" d="M12 23.5c3.1 0 5.7-1 7.6-2.8l-3.7-2.9c-1 .7-2.3 1.1-3.9 1.1-3 0-5.5-2-6.4-4.7H1.8v3C3.7 21 7.6 23.5 12 23.5z" />
      <path fill="#FBBC05" d="M5.6 14.2a6.9 6.9 0 0 1 0-4.4v-3H1.8a11.5 11.5 0 0 0 0 10.4z" />
      <path fill="#EA4335" d="M12 5.1c1.7 0 3.2.6 4.4 1.7l3.3-3.3C17.7 1.6 15.1.5 12 .5 7.6.5 3.7 3 1.8 6.8l3.8 3c.9-2.7 3.4-4.7 6.4-4.7z" />
    </svg>
  );
}

function YoutubeMark() {
  return (
    <svg viewBox="0 0 24 24" className={S} aria-hidden="true">
      <rect x="1" y="4.5" width="22" height="15" rx="4.2" fill="#FF0000" />
      <path d="M10 8.7l5.4 3.3-5.4 3.3z" fill="#fff" />
    </svg>
  );
}

function RedditMark() {
  return (
    <svg viewBox="0 0 24 24" className={S} aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#FF4500" />
      <circle cx="12" cy="14" r="6.4" fill="#fff" />
      <circle cx="9.7" cy="13.4" r="1.15" fill="#FF4500" />
      <circle cx="14.3" cy="13.4" r="1.15" fill="#FF4500" />
      <path d="M9.4 16.4c1.5 1.1 3.7 1.1 5.2 0" stroke="#FF4500" strokeWidth="1.1" strokeLinecap="round" fill="none" />
      <circle cx="19.4" cy="8.4" r="2" fill="#fff" />
      <circle cx="12" cy="6.3" r="1.5" fill="#fff" />
      <path d="M12 6.3l6.2 1.6" stroke="#fff" strokeWidth="1.2" />
    </svg>
  );
}

const TIKTOK = "M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z";
function TiktokMark() {
  return (
    <svg viewBox="-1.5 -1.5 27 27" className={S} aria-hidden="true">
      <path d={TIKTOK} fill="#25F4EE" transform="translate(-.9 -.7)" />
      <path d={TIKTOK} fill="#FE2C55" transform="translate(.9 .7)" />
      <path d={TIKTOK} fill="#0B0B1E" />
    </svg>
  );
}

function XMark() {
  return (
    <svg viewBox="-2 -2 28 28" className={S} aria-hidden="true">
      <path fill="#0B0B1E" d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" />
    </svg>
  );
}

/** Los canales sin marca propia, con el mismo trazo que el resto de la bienvenida. */
const Trazo = ({ gris, children }: { gris?: boolean; children: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" className={S} fill="none" stroke={gris ? "#5E5E70" : "#1D33FD"} strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);

/** El dibujo de cada opción del paso "¿Cómo nos has encontrado?". */
export function SourceMark({ id }: { id: string }) {
  switch (id) {
    case "ai": return <OpenAiMark />;
    case "linkedin": return <LinkedInMark />;
    case "instagram": return <InstagramMark />;
    case "facebook": return <FacebookMark />;
    case "google": return <GoogleMark />;
    case "youtube": return <YoutubeMark />;
    case "reddit": return <RedditMark />;
    case "tiktok": return <TiktokMark />;
    case "x": return <XMark />;
    case "email": return <Trazo><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M3.5 7.5 12 13.5l8.5-6" /></Trazo>;
    case "blog": return <Trazo><path d="M6 3h8l4.5 4.5V21H6zM14 3v5h4.5M9 12.500h6M9 16.500h4" /></Trazo>;
    case "podcast": return <Trazo><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.500a6.5 6.5 0 0 0 13 0M12 18v3" /></Trazo>;
    case "friend": return <Trazo><circle cx="9" cy="8" r="3.6" /><path d="M2.5 20c.5-4 3-6 6.5-6s6 2 6.5 6M16 4.800a3.6 3.6 0 0 1 0 6.400M18.5 14.600c1.8.9 2.8 2.7 3 5.4" /></Trazo>;
    case "other": return <Trazo gris><path d="M5.5 12h.01M12 12h.01M18.5 12h.01" strokeWidth={3.6} /></Trazo>;
    default: return <Trazo gris><path d="M4 4l16 16M9.5 5.600A9.7 9.7 0 0 1 12 5.300c5 0 8.2 3.6 9.5 6.700a12 12 0 0 1-2.7 3.800M6.3 7.500A12.5 12.5 0 0 0 2.5 12c1.3 3.1 4.5 6.7 9.5 6.7 1.4 0 2.7-.3 3.8-.8M10 10.200a2.7 2.7 0 0 0 3.8 3.8" /></Trazo>;
  }
}
