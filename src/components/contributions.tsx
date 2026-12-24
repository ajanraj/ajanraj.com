"use client";

import {
  type Activity,
  ContributionGraph,
  ContributionGraphBlock,
  ContributionGraphCalendar,
  ContributionGraphFooter,
  ContributionGraphLegend,
  ContributionGraphTotalCount,
} from "@/components/ui/kibo-ui/contribution-graph";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { format, parseISO } from "date-fns";
import { motion, type Transition } from "framer-motion";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { ArrowLeftRight } from "lucide-react";
import { cn } from "@/lib/utils";

type ContributionsProps = {
  data: Activity[];
};

export const Contributions = ({ data }: ContributionsProps) => {
  const reduceMotion = useReducedMotion();
  const first = data.at(0);
  const last = data.at(-1);
  const range =
    first && last
      ? `${format(parseISO(first.date), "MMM yyyy")} – ${format(parseISO(last.date), "MMM yyyy")}`
      : "";
  const tooltipTransition: Transition = reduceMotion
    ? { duration: 0 }
    : { duration: 0.15, ease: "easeOut" };

  return (
    <ContributionGraph className="@container w-full" data={data}>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{range}</span>
        <span aria-hidden="true" className="flex items-center gap-1.5 @min-[38rem]:hidden">
          <ArrowLeftRight className="size-3.5" /> Scroll
        </span>
      </div>
      <ContributionGraphCalendar
        aria-label={`GitHub contributions, ${range}`}
        className="w-full rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring @max-[38rem]:pl-4 @max-[38rem]:not-focus-visible:[mask-image:linear-gradient(to_right,transparent,black_1rem)] [&>svg]:h-auto [&>svg]:w-full [&>svg]:min-w-[38rem]"
        role="region"
        tabIndex={0}
      >
        {({ activity, dayIndex, weekIndex }) => {
          const block = (
            <ContributionGraphBlock
              activity={activity}
              className={cn(
                'data-[level="0"]:fill-muted dark:data-[level="0"]:fill-muted/40',
                'data-[level="1"]:fill-primary/20 dark:data-[level="1"]:fill-primary/30',
                'data-[level="2"]:fill-primary/40 dark:data-[level="2"]:fill-primary/50',
                'data-[level="3"]:fill-primary/65 dark:data-[level="3"]:fill-primary/70',
                'data-[level="4"]:fill-secondary/80 dark:data-[level="4"]:fill-secondary/70',
                "[transform-box:fill-box] [transform-origin:center] motion-safe:transition-transform duration-150 ease-out motion-safe:hover:scale-[1.2]",
              )}
              dayIndex={dayIndex}
              weekIndex={weekIndex}
            />
          );

          if (activity.count === 0) {
            return block;
          }

          return (
            <Tooltip>
              <TooltipTrigger asChild>{block}</TooltipTrigger>
              <TooltipContent className="whitespace-nowrap">
                {format(parseISO(activity.date), "dd MMMM yyyy")} · {activity.count} contributions
              </TooltipContent>
            </Tooltip>
          );
        }}
      </ContributionGraphCalendar>
      <ContributionGraphFooter className="items-center justify-between gap-x-4 gap-y-2 text-xs sm:text-sm">
        <ContributionGraphTotalCount>
          {({ totalCount }) => `${totalCount.toLocaleString("en-US")} contributions`}
        </ContributionGraphTotalCount>
        <ContributionGraphLegend className="ml-0">
          {({ level }) => (
            <motion.div
              animate="rest"
              className="relative flex h-3 w-3 items-center justify-center"
              data-level={level}
              initial="rest"
              whileHover="hover"
            >
              <div
                className={cn(
                  "h-full w-full rounded-xs border border-border",
                  level === 0 && "bg-muted dark:bg-muted/40",
                  level === 1 && "bg-primary/20 dark:bg-primary/30",
                  level === 2 && "bg-primary/40 dark:bg-primary/50",
                  level === 3 && "bg-primary/65 dark:bg-primary/70",
                  level === 4 && "bg-secondary/80 dark:bg-secondary/70",
                )}
              />
              <motion.span
                className="-top-8 pointer-events-none absolute rounded bg-popover px-2 py-1 text-popover-foreground text-xs shadow-md"
                transition={tooltipTransition}
                variants={{
                  rest: { opacity: 0, y: 4 },
                  hover: { opacity: 1, y: 0 },
                }}
              >
                Level {level}
              </motion.span>
            </motion.div>
          )}
        </ContributionGraphLegend>
      </ContributionGraphFooter>
    </ContributionGraph>
  );
};
