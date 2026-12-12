import { APP_LOGO_URL, APP_NAME } from "@/lib/brand";

/**
 * Product logo + name. Uses VITE_APP_LOGO_URL when set, otherwise the default
 * dot mark. The name comes from VITE_APP_NAME (see src/lib/brand.ts).
 */
export function BrandMark({
  size = 24,
  className = "",
  nameClassName = "font-bold tracking-tight text-base",
}: {
  size?: number;
  className?: string;
  nameClassName?: string;
}) {
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      {APP_LOGO_URL ? (
        <img
          src={APP_LOGO_URL}
          alt=""
          width={size}
          height={size}
          className="rounded object-contain"
          style={{ width: size, height: size }}
        />
      ) : (
        <span
          className="bg-accent rounded flex items-center justify-center shrink-0"
          style={{ width: size, height: size }}
        >
          <span
            className="bg-white rounded-full"
            style={{ width: size * 0.42, height: size * 0.42 }}
          />
        </span>
      )}
      <span className={nameClassName}>{APP_NAME}</span>
    </span>
  );
}
