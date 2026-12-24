import { Link } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { enterMotion } from "@/components/motion/enter";
import { useReducedMotion } from "@/lib/use-reduced-motion";

/** Shown for any address, post or project that does not exist. */
export function NotFound({ title }: { title: string }) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.main
      className="page-inset min-h-[60vh]"
      {...enterMotion({ reduceMotion, y: 12, duration: 0.32 })}
    >
      <h1 className="page-title">{title}</h1>
      <p className="page-intro">
        The link may be old or mistyped.{" "}
        <Link className="underline underline-offset-4" to="/">
          Go to the homepage
        </Link>
      </p>
    </motion.main>
  );
}
