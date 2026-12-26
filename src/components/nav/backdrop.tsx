import { useState } from "react";
import { cn } from "@/lib/utils";

/** A picture that fades over the one before it, once it has arrived. */
export function Backdrop({ src, className }: { src: string; className?: string }) {
  const [pictures, setPictures] = useState([src]);
  if (pictures.at(-1) !== src) setPictures([...pictures.filter((picture) => picture !== src), src]);
  return (
    <div className={cn("nav-backdrop", className)}>
      {pictures.map((picture) => (
        <img
          key={picture}
          src={picture}
          alt=""
          draggable={false}
          onLoad={(event) => event.currentTarget.setAttribute("data-loaded", "")}
          // The ones below it can't be seen any more.
          onTransitionEnd={() => {
            if (picture === src) setPictures([src]);
          }}
        />
      ))}
    </div>
  );
}
