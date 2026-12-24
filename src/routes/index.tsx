import { createFileRoute, Link } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { endOfWeek, startOfDay, subDays } from "date-fns";
import { ChevronRight } from "lucide-react";
import { motion, type Transition } from "framer-motion";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { z } from "zod";
import { Contributions } from "@/components/contributions";
import ProjectCard from "@/components/project-card";
import { Button } from "@/components/ui/button";
import RESUME from "@/data/resume";
import { enterMotion } from "@/components/motion/enter";

const username = "ajanraj";
const publicationLinkClassName =
  "underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const contributionsResponseSchema = z.object({
  contributions: z.array(
    z.object({
      date: z.string(),
      count: z.number(),
      level: z.number(),
    }),
  ),
});

type ContributionsResponse = z.infer<typeof contributionsResponseSchema>;

let lastContributionsResponse: ContributionsResponse | null = null;

/** Falls back to the last good response, or null, so an API outage or rate limit can't break the homepage. */
async function fetchContributions(): Promise<ContributionsResponse | null> {
  try {
    const url = new URL(`/v4/${username}`, "https://github-contributions-api.jogruber.de");
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`GitHub contributions API returned ${response.status}`);
    lastContributionsResponse = contributionsResponseSchema.parse(await response.json());
  } catch (error) {
    console.error("Could not refresh GitHub contributions:", error);
  }
  return lastContributionsResponse;
}

const getContributions = createServerFn().handler(async () => {
  const data = await fetchContributions();
  if (!data) return { contributions: null };

  // Calculate exactly 309 data points (44 weeks + 1 day)
  const today = startOfDay(new Date());
  // End date: End of current week (Saturday)
  const endDate = endOfWeek(today, { weekStartsOn: 0 }); // Sunday as week start
  // Start date: 308 days before end date (309 days total)
  const startDate = subDays(endDate, 308);

  // Filter contributions to this exact range
  const recentContributions = data.contributions.filter((contribution) => {
    const contributionDate = new Date(contribution.date);
    return contributionDate >= startDate && contributionDate <= endDate;
  });

  // Sort by date (oldest to newest for proper display)
  const sortedData = recentContributions.sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
  );

  return { contributions: sortedData };
});

export const Route = createFileRoute("/")({
  loader: () => getContributions(),
  staleTime: 1000 * 60 * 5,
  head: () => ({
    meta: [
      { title: "Ajan Raj" },
      {
        name: "description",
        content: "Building things that matter, one project at a time.",
      },
      { property: "og:title", content: "Ajan Raj" },
      {
        property: "og:description",
        content: "Building things that matter, one project at a time.",
      },
      { property: "og:url", content: "https://ajanraj.com" },
      { name: "twitter:title", content: "Ajan Raj" },
      {
        name: "twitter:description",
        content: "Building things that matter, one project at a time.",
      },
    ],
    links: [{ rel: "canonical", href: "https://ajanraj.com" }],
  }),
  component: HomePage,
});

const shortMonth = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function formatMonth(value: string) {
  return value === "Present" ? value : shortMonth.format(new Date(value));
}

function TimelineDetails({ dates, location }: { dates: string; location: string }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs leading-5 text-muted-foreground sm:flex-col sm:text-right sm:text-sm">
      <span className="sm:text-foreground">{dates}</span>
      <span>{location}</span>
    </div>
  );
}

function HomePage() {
  const { contributions } = Route.useLoaderData();
  const reduceMotion = useReducedMotion();
  const pageMotion = enterMotion({ reduceMotion, y: 12, duration: 0.32 });
  const sectionMotion = (delay = 0) => enterMotion({ reduceMotion, y: 10, duration: 0.28, delay });
  const itemMotion = (delay = 0) => enterMotion({ reduceMotion, y: 8, duration: 0.22, delay });
  const hoverTransition: Transition = {
    duration: reduceMotion ? 0 : 0.15,
    ease: [0.25, 0.1, 0.25, 1],
  };

  return (
    <motion.main {...pageMotion}>
      {/* Intro Section */}
      <motion.div
        className="page-inset flex items-center gap-4 border-y border-dashed py-7 max-[18rem]:flex-col max-[18rem]:items-start sm:gap-6 sm:py-8"
        {...sectionMotion(0.04)}
      >
        <motion.img
          alt=""
          className="size-16 shrink-0 rounded-full object-cover sm:size-20"
          height={80}
          src={RESUME.avatar_path}
          width={80}
          transition={hoverTransition}
          whileHover={reduceMotion ? undefined : { scale: 1.02 }}
        />
        <div>
          <h1 className="page-title">{RESUME.name}</h1>
          <p className="mt-1 text-pretty text-sm leading-relaxed text-muted-foreground sm:text-lg">
            {RESUME.bio.intro}
          </p>
        </div>
      </motion.div>

      {/* GitHub Recent Activity */}
      <motion.div className="page-inset py-8" {...sectionMotion(0.08)}>
        <h2 className="section-title">Recent GitHub Activity</h2>
        <div className="mt-4">
          {contributions ? (
            <Contributions data={contributions} />
          ) : (
            <p className="text-sm text-muted-foreground">
              GitHub activity isn&apos;t available right now. Please check back later.
            </p>
          )}
        </div>
      </motion.div>

      {/* About Me Section */}
      <motion.div className="page-inset border-t border-dashed py-8" {...sectionMotion(0.12)}>
        <h2 className="section-title">About Me</h2>
        <div className="mt-3 space-y-4 leading-7 text-foreground/90">
          <p>
            I&apos;m passionate about creating things that teach me something new or solve problems
            that matter. Coding feels like a kind of magic to me, the way an idea can turn into
            something real that others can use or enjoy. I grow the most when I&apos;m building,
            experimenting, and learning along the way, so I try to live with a project-first
            mindset.
          </p>
          <p>
            I spend a lot of time reflecting on life, where we&apos;re all headed, and how I fit
            into the bigger picture. I think it&apos;s important to slow down sometimes and ask if
            you&apos;re heading in the direction you really want to go.
          </p>
          <p>
            When I&apos;m not working on something new or lost in thought, I love traveling to new
            places with no strict plans, just following the road and seeing what happens. Travel
            helps me reset, and{" "}
            <Link className="underline underline-offset-4 hover:opacity-100" to="/photos">
              photography
            </Link>{" "}
            has become my way of holding onto those moments and sharing what they felt like with
            others.
          </p>
          <p>
            At the end of the day, I know I get to do all this because of the love and sacrifices of
            my parents, and I carry that gratitude with me in everything I do.
          </p>
        </div>
      </motion.div>

      {/* Publications Section */}
      <motion.div className="page-inset border-t border-dashed py-8" {...sectionMotion(0.16)}>
        <h2 className="section-title">Publications</h2>
        <div className="mt-4 space-y-6">
          {RESUME.publications.map((publication, index) => (
            <motion.article
              className="grid items-start gap-4 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-5"
              key={publication.title}
              {...itemMotion(0.2 + index * 0.04)}
            >
              <div className="w-32 overflow-hidden rounded-md border bg-muted sm:w-auto">
                <img
                  alt=""
                  aria-hidden="true"
                  className="h-auto w-full object-contain"
                  height={publication.thumbnail_height}
                  loading="lazy"
                  src={publication.thumbnail_path}
                  width={publication.thumbnail_width}
                />
              </div>
              <div className="min-w-0">
                <h3 className="text-base leading-snug">
                  <a
                    className={`font-medium ${publicationLinkClassName}`}
                    href={publication.abstract_url}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    {publication.title}
                  </a>
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {publication.authors.map((author, authorIndex) => (
                    <span key={author}>
                      {author === RESUME.name ? (
                        <strong className="font-medium text-foreground">{author}</strong>
                      ) : (
                        author
                      )}
                      {authorIndex < publication.authors.length - 1 ? ", " : ""}
                    </span>
                  ))}
                </p>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {publication.summary}
                </p>
                <div className="mt-3 flex items-center gap-3 text-sm">
                  <span className="text-muted-foreground">
                    {publication.status} · {publication.venue} {publication.year}
                  </span>
                  <a
                    className={publicationLinkClassName}
                    href={publication.pdf_url}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    PDF
                  </a>
                </div>
              </div>
            </motion.article>
          ))}
        </div>
      </motion.div>

      {/* Experience Section */}
      <motion.div className="page-inset border-t border-dashed py-8" {...sectionMotion(0.2)}>
        <h2 className="section-title">Experience</h2>
        <div className="mt-5 space-y-6">
          {RESUME.experience.map((experience, index) => (
            <motion.div
              key={`${experience.company}-${experience.role}-${experience.start_date}`}
              {...itemMotion(0.24 + index * 0.04)}
            >
              <div className="flex items-start gap-3.5">
                <a
                  aria-label={experience.company}
                  className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-border/50 p-2.5 hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&>svg]:h-full [&>svg]:max-w-full"
                  href={experience.company_website}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {experience.icon}
                </a>
                <div className="grid flex-1 gap-x-5 gap-y-1 sm:grid-cols-[1fr_auto]">
                  <div>
                    <h3>{experience.company}</h3>
                    <p className="mt-0.5 text-sm text-muted-foreground">{experience.role}</p>
                  </div>
                  <TimelineDetails
                    dates={`${formatMonth(experience.start_date)} – ${formatMonth(experience.end_date)}`}
                    location={experience.location}
                  />
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      </motion.div>

      {/* Education Section */}
      <motion.div className="page-inset border-t border-dashed py-8" {...sectionMotion(0.24)}>
        <h2 className="section-title">Education</h2>
        <div className="mt-5 space-y-6">
          {RESUME.education.map((education, index) => (
            <motion.div key={education.institution} {...itemMotion(0.28 + index * 0.04)}>
              <div className="grid gap-x-5 gap-y-1 sm:grid-cols-[1fr_auto]">
                <div>
                  <h3>{education.institution}</h3>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {education.degree}, {education.major}
                  </p>
                </div>
                <TimelineDetails
                  dates={`${education.start_year} – ${education.end_year}`}
                  location={education.location}
                />
              </div>
            </motion.div>
          ))}
        </div>
      </motion.div>

      {/* Projects Section */}
      <motion.div className="page-inset border-t border-dashed pt-8" {...sectionMotion(0.28)}>
        <h2 className="section-title">Projects</h2>
        <p className="mt-3 mb-6 text-muted-foreground">
          Here are some of my notable projects that showcase my skills and interests:
        </p>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          {RESUME.projects.slice(0, 4).map((project, index) => (
            <motion.div key={project.name} {...itemMotion(0.32 + index * 0.04)}>
              <ProjectCard project={project} />
            </motion.div>
          ))}
        </div>
        <div className="mt-6 flex justify-center">
          <Button asChild size="sm" variant="ghost">
            <Link to="/projects">
              View All Projects <ChevronRight />
            </Link>
          </Button>
        </div>
      </motion.div>
    </motion.main>
  );
}
