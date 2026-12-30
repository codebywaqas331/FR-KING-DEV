"use client";

import { useEffect, useState } from "react";
import App from "../App";

export default function Page() {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return <main className="bot-page" />;
  return <App />;
}
