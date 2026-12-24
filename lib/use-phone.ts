"use client";

import { useEffect, useState } from "react";

/** True on a phone-sized screen (below Tailwind's md, 768px). False on the server and first render. */
export function usePhone(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const mq = matchMedia("(max-width: 767px)");
    const h = () => setPhone(mq.matches);
    h();
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  }, []);
  return phone;
}
