import { useId } from "react";
import { CupSoda, Zap, GlassWater } from "lucide-react";
import type { Favorite } from "@/lib/model";

export function DrinkIcon({ drink }: { drink: Favorite }) {
  const type = drink.category ?? "Coffee";
  const tea = type === "Tea",
    shot = /espresso/i.test(drink.name),
    green = /green|matcha/i.test(drink.name);
  if (!tea && type !== "Coffee") {
    const Icon = type === "Soda" ? CupSoda : type === "Energy drink" ? Zap : GlassWater;
    return (
      <span aria-hidden="true" className="drink-icon">
        <Icon size={22} />
      </span>
    );
  }
  return (
    <svg viewBox="0 0 52 48" className="drink-art" aria-hidden="true">
      <ellipse cx="25" cy="42" rx="21" ry="4" fill="#594832" opacity=".12" />
      <path d="M3 37q23 10 45 0Q26 54 3 37Z" fill={tea ? "#a4c6b6" : "#c7b5a4"} />
      <ellipse
        cx="25"
        cy="37"
        rx="22"
        ry="4"
        fill={tea ? "#d3e6d5" : "#eee4da"}
        stroke={tea ? "#85a89d" : "#bfae9c"}
      />
      <g transform={shot ? "translate(4 9) scale(.82)" : undefined}>
        <path
          d="M38 18c16-4 11 12-2 12"
          fill="none"
          stroke={tea ? "#6d9188" : "#a8947d"}
          strokeWidth="4"
        />
        <path
          d="M6 15 Q6 39 23 39 Q40 39 40 15Z"
          fill={tea ? "#86b6a8" : shot ? "#bc8261" : "#ceaf91"}
          stroke={tea ? "#598978" : "#95745b"}
          strokeWidth="1.15"
        />
        <path
          d="M7 15 Q10 35 21 38 Q29 39 34 33 Q25 34 24 16Z"
          fill={tea ? "#cee2cf" : shot ? "#f2d2ad" : "#f4e1c9"}
        />
        <ellipse
          cx="23"
          cy="15"
          rx="17"
          ry="6"
          fill={green ? "#a0b451" : tea ? "#b9682a" : "#6e361a"}
          stroke={tea ? "#deeddf" : "#fff3df"}
          strokeWidth="2.4"
        />
        <path
          d="M10 15q6-7 24-2"
          stroke={tea ? "#ebdd94" : "#ce8144"}
          strokeWidth="2"
          fill="none"
        />
        <path
          d="M13 22q2 7 4 8"
          fill="none"
          stroke="#fff"
          opacity=".85"
          strokeLinecap="round"
          strokeWidth="2"
        />
      </g>
      {tea ? (
        <>
          <path d="M28 14q11 4 9 11" fill="none" stroke="#584f3c" />
          <path d="m34 24 5 1-1 7-6-1Z" fill="#fff1d4" stroke="#817b56" />
        </>
      ) : (
        !shot && (
          <path
            d="M16 8C11 4 19 4 17 1M24 7C20 3 27 3 25 0"
            fill="none"
            stroke="#9b8978"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        )
      )}
    </svg>
  );
}
export function Wordmark() {
  return (
    <span className="brand">
      <svg viewBox="0 0 40 40" fill="currentColor" aria-hidden="true">
        <path d="M3 18C3 8 12 2 25 3c-6 3-7 8-8 13C15 23 11 25 5 26Q3 23 3 18Z" />
        <path d="M8 30c7-3 11-6 13-14C23 9 26 6 31 5c9 10 6 22-2 28-7 5-15 4-21-3Z" />
      </svg>
      CafLife
    </span>
  );
}
// Original café landscape. Inline paths stay crisp offline and scale with the type.
export function CoffeeArt({ compact = false }: { compact?: boolean }) {
  const id = useId().replaceAll(":", "");
  return (
    <svg
      className={compact ? "coffee-art compact-art" : "coffee-art"}
      viewBox={compact ? "117 126 362 264" : "0 0 560 430"}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={id + "arch"}>
          <path d="M48 342V239a232 225 0 0 1 464 0v103Z" />
        </clipPath>
        <linearGradient id={id + "sky"} x2="0" y2="1">
          <stop stopColor="#f3b879" />
          <stop offset=".65" stopColor="#ffdfaa" />
        </linearGradient>
        <pattern id={id + "print"} width="4" height="4" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r=".7" fill="#563726" opacity=".19" />
        </pattern>
        <g id={id + "tree"}>
          <path d="M0 0v-28" stroke="#343828" strokeWidth="3" />
          <path d="M0-84C-8-72-15-20 0-15 14-20 9-63 0-84" fill="#384531" />
        </g>
        <g id={id + "bean"}>
          <ellipse rx="19" ry="12" fill="#4b281b" />
          <path d="M-17 2C0-7-1 7 17-2C6 9-6-3-17 2" fill="#e49c64" />
        </g>
        <g id={id + "sprig"} fill="#334532">
          <path d="M0 0Q20-55 48-118" stroke="#314331" strokeWidth="3" fill="none" />
          <path d="M45-109Q31-138 67-166Q70-131 45-109M37-88Q39-128 4-136Q2-103 37-88M33-77Q56-114 95-102Q78-76 33-77M20-49Q23-89-19-94Q-11-58 20-49M13-33Q44-77 82-52Q57-28 13-33" />
          <path
            d="M43-103L60-150M35-90L15-123M31-75L80-97M19-50L-8-85M12-32L67-51"
            stroke="#8a935d"
            strokeWidth="1.5"
          />
        </g>
      </defs>
      {!compact && (
        <>
          <g clipPath={"url(#" + id + "arch)"}>
            <path fill={"url(#" + id + "sky)"} d="M0 0h560v343H0z" />
            <circle cx="359" cy="120" r="58" fill="#fff2bd" />
            <path
              d="M61 91h163M103 100h75m175 35h176m-130-8h61M41 150h93"
              stroke="#ffedc8"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <path d="M0 158Q77 186 137 145T261 147Q345 196 422 129T580 161V355H0" fill="#df8851" />
            <path d="M0 131C158 128 210 227 305 216S441 151 560 179V360H0" fill="#b75333" />
            <path d="M560 136C427 147 418 235 269 227S124 192 0 191V345H560" fill="#8c472f" />
            <path d="M0 210C174 143 251 287 560 219V356H0" fill="#abac6c" />
            <path d="M0 252C145 172 187 258 312 269S445 180 560 205V345H0" fill="#65764d" />
            <g fill="none" stroke="#b2b477" strokeWidth="2">
              {Array.from({ length: 12 }, (_, i) => (
                <path
                  key={i}
                  d={`M${338 + i * 15} 349Q${358 + i * 14} 233 ${560 + i * 3} ${211 + i * 3}`}
                />
              ))}
            </g>
            <path d="M0 231Q120 248 220 301T560 255V356H0" fill="#384b37" />
            <use href={"#" + id + "tree"} transform="translate(111 227) scale(.88)" />
            <use href={"#" + id + "tree"} transform="translate(129 223) scale(.62)" />
            <use href={"#" + id + "tree"} transform="translate(454 222) scale(.7)" />
            <path d="M0 0h560v345H0z" fill={"url(#" + id + "print)"} />
          </g>
          <path
            d="M155 116q10-5 19 3 4-11 16-12m12-30q8-4 16 3 4-8 12-9m172 35q7-3 12 2 3-6 9-7"
            stroke="#613c2b"
            strokeWidth="2.7"
            strokeLinecap="round"
          />
          <use href={"#" + id + "sprig"} transform="translate(469 335) rotate(9)" />
          <use href={"#" + id + "sprig"} transform="translate(113 345) scale(-1 1) rotate(11)" />
          <path d="M17 342H544" stroke="#4e2d1f" strokeWidth="3" strokeLinecap="round" />
          <ellipse cx="275" cy="365" rx="227" ry="20" fill="#72351a" opacity=".12" />
        </>
      )}
      <g stroke="#40261c" strokeWidth="4" strokeLinejoin="round">
        <path d="M121 334q11 50 161 50t161-50Z" fill="#c66b38" />
        <ellipse cx="282" cy="335" rx="161" ry="32" fill="#fff0cc" />
        <ellipse cx="282" cy="338" rx="126" ry="21" fill="#995331" />
        <path d="M369 229C461 183 465 303 362 307l8-22c65-6 62-61 3-37Z" fill="#f9d7a5" />
        <path d="M169 215Q172 314 243 334v7q35 11 77 0v-8q70-23 74-118Z" fill="#fff4dc" />
        <path d="M334 245q-8 63-59 94l40 1v-9q68-24 76-107Z" fill="#ebaf77" stroke="none" />
        <path
          d="M180 270Q284 320 383 269M184 281Q280 326 378 281"
          stroke="#b84b27"
          strokeWidth="6"
          fill="none"
        />
        <ellipse cx="281.5" cy="216" rx="112" ry="36" fill="#fff0cc" />
        <ellipse cx="281" cy="220" rx="101" ry="26" fill="#713e25" strokeWidth="3" />
        <ellipse cx="281" cy="221" rx="88" ry="21" fill="#3f2219" stroke="none" />
      </g>
      <path
        d="M205 220q46-33 143-7m-39 22q47-3 51-15"
        stroke="#a86939"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M265 214c-57-48 55-61 3-110 80 48-33 70-3 110M303 198c-32-34 45-38 13-69 58 30-28 46-13 69M229 187c-35-21 28-36 2-57 46 27-13 37-2 57"
        fill="#fff7df"
      />
      {!compact && (
        <>
          <use href={"#" + id + "bean"} transform="translate(116 375) rotate(28)" />
          <use href={"#" + id + "bean"} transform="translate(163 391) rotate(-19)" />
          <use href={"#" + id + "bean"} transform="translate(444 372) rotate(-35)" />
        </>
      )}
    </svg>
  );
}
