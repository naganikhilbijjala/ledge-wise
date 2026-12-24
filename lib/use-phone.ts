"use client";

import { useEffect, useState } from "react";

/** True on a phone-sized screen (below Tailwind's md, 768px). False on the server and first render. */
export function usePhone(): boolean {
  return useMedia("(max-width: 767px)");
}

/** True where fingers do the work: phones and tablets of any size. */
export function useTouch(): boolean {
  return useMedia("(max-width: 767px), (pointer: coarse)");
}

function useMedia(query: string): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const mq = matchMedia(query);
    const h = () => setPhone(mq.matches);
    h();
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  }, [query]);
  return phone;
}
