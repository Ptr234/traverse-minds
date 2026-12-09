import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { SectionBar } from "@/components/magazine/SectionBar";
import { Breadcrumbs } from "@/components/seo/Breadcrumbs";
import { Kicker, SectionHeader } from "@/components/magazine/primitives";
import { getMagazineContent, formatStoryDate, type Story } from "@/lib/content";
import { getSiteSettings } from "@/lib/cms";

export const metadata: Metadata = {
  title: "Events",
  description: "Luncheons, conferences, hackathons and workshops curated for Africa's cybersecurity decision-makers.",
};

const TAKE_PART = [
  {
    title: "Speak at our events",
    text: "Share your expertise with Africa's cybersecurity, policy and technology community at the Cyber Luncheon and our forums.",
    img: "eventsSpeakImage" as const,
    label: "Propose a talk",
    href: "/contact?subject=speaking",
    number: "01",
  },
  {
    title: "Sponsor an event",
    text: "Put your organisation in front of the banks, regulators and agencies shaping digital security in the region.",
    img: "eventsSponsorImage" as const,
    label: "Sponsorship enquiry",
    href: "/contact?subject=sponsorship",
    number: "02",
  },
];

function EventCard({ story }: { story: Story }) {
  return (
    <article className="group flex h-full flex-col border border-black/10 bg-white transition-shadow duration-200 hover:shadow-card">
      <Link href={story.href} className="relative block aspect-[16/10] overflow-hidden bg-gn-800 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent" aria-label={`Read about ${story.title}`}>
        {story.image ? (
          <Image src={story.image} alt={story.imageAlt ?? ""} fill className="object-cover transition-transform duration-500 group-hover:scale-[1.03]" sizes="(max-width: 768px) 100vw, (max-width: 1100px) 50vw, 33vw" />
        ) : (
          <div className="absolute inset-0 bg-[linear-gradient(135deg,#212429_0%,#313439_58%,#c43a00_160%)]" aria-hidden="true" />
        )}
        <span className="absolute left-4 top-4 bg-white px-3 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-black">{formatStoryDate(story.date)}</span>
      </Link>
      <div className="flex flex-1 flex-col p-5 md:p-6">
        <p className="eyebrow-accent">{story.kicker}</p>
        <h3 className="mt-3 font-serif text-[23px] font-semibold leading-tight text-black">
          <Link href={story.href} className="transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{story.title}</Link>
        </h3>
        {story.dek && <p className="mt-3 line-clamp-3 text-[15px] leading-relaxed text-gn-400">{story.dek}</p>}
        <div className="mt-auto pt-5">
          {story.location && <p className="border-t border-black/10 pt-4 text-[13px] text-gn-500">{story.location}</p>}
          <Link href={story.href} className="mt-4 inline-flex min-h-11 items-center gap-2 text-[13px] font-bold text-black transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            Event details <span aria-hidden="true" className="transition-transform group-hover:translate-x-1">→</span>
          </Link>
        </div>
      </div>
    </article>
  );
}

export default async function EventsPage() {
  const [{ upcomingEvents, pastEvents }, settings] = await Promise.all([getMagazineContent(), getSiteSettings()]);

  return (
    <>
      <SectionBar />
      <header className="container-max pt-8">
        <Breadcrumbs items={[{ name: "Home", href: "/" }, { name: "Events", href: "/events" }]} />
        <div className="mt-7 grid overflow-hidden bg-gn-900 lg:grid-cols-[1.02fr_0.98fr]">
          <div className="flex flex-col justify-center px-6 py-10 sm:px-10 sm:py-14 lg:px-14 lg:py-16">
            <Kicker>Traverse Events · Ideas into action</Kicker>
            <h1 className="mt-4 max-w-2xl font-serif text-[42px] font-semibold leading-[1.04] tracking-[-0.02em] text-black sm:text-[54px] lg:text-[62px]">Where Africa&apos;s digital future gets shaped.</h1>
            <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-gn-400 sm:text-[18px]">Luncheons, conferences, hackathons and workshops bringing together the people securing and building Africa&apos;s digital society.</p>
            <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
              <Button variant="primary" size="md" href={upcomingEvents[0]?.href ?? "#upcoming-events"}>{upcomingEvents.length ? "Explore upcoming events" : "Explore our events"}</Button>
              <Link href="#take-part" className="inline-flex min-h-11 items-center text-[14px] font-semibold text-black underline decoration-black/30 underline-offset-4 transition-colors hover:text-accent hover:decoration-accent">Get involved</Link>
            </div>
            <div className="mt-10 flex gap-8 border-t border-black/10 pt-5">
              <div><p className="font-mono text-[23px] font-semibold text-black">{upcomingEvents.length.toString().padStart(2, "0")}</p><p className="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-gn-500">Coming up</p></div>
              <div><p className="font-mono text-[23px] font-semibold text-black">{pastEvents.length.toString().padStart(2, "0")}</p><p className="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-gn-500">Past events</p></div>
            </div>
          </div>
          <div className="relative min-h-[280px] bg-gn-800 sm:min-h-[380px] lg:min-h-full">
            <Image src={settings.eventsSpeakImage} alt="A Traverse Minds event bringing people together" fill priority className="object-cover" sizes="(max-width: 1024px) 100vw, 50vw" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" aria-hidden="true" />
            <p className="absolute bottom-5 left-5 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-white sm:bottom-7 sm:left-7">Conversations that move the continent forward</p>
          </div>
        </div>
      </header>

      <section id="upcoming-events" className="scroll-mt-24 bg-white">
        <div className="container-max py-12 sm:py-14">
          <SectionHeader title="Upcoming events" />
          {upcomingEvents.length > 0 ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {upcomingEvents.slice(0, 6).map((story) => <EventCard key={story.href} story={story} />)}
            </div>
          ) : (
            <div className="grid gap-6 border-y border-black/10 py-7 sm:grid-cols-[1fr_auto] sm:items-center">
              <div>
                <p className="font-serif text-[24px] font-semibold text-black">The next gathering is in the works.</p>
                <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-gn-400">Subscribe to the briefing to hear when registration opens for the next Cyber Luncheon and community forum.</p>
              </div>
              <Button variant="outline" size="sm" href="/#newsletter">Subscribe to the briefing</Button>
            </div>
          )}
        </div>
      </section>

      {pastEvents.length > 0 && (
        <section className="bg-gn-900">
          <div className="container-max py-12 sm:py-14">
            <SectionHeader title="Recent gatherings" />
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {pastEvents.slice(0, 3).map((story) => <EventCard key={story.href} story={story} />)}
            </div>
          </div>
        </section>
      )}

      <section id="take-part" className="scroll-mt-24 bg-white">
        <div className="container-max py-12 sm:py-14">
          <div className="flex flex-col justify-between gap-3 border-b border-black/15 pb-5 sm:flex-row sm:items-end">
            <div><Kicker>Join the conversation</Kicker><h2 className="mt-2 font-serif text-[34px] font-semibold leading-tight text-black sm:text-[40px]">Take part</h2></div>
            <p className="max-w-md text-[15px] leading-relaxed text-gn-400">Help bring the region&apos;s cybersecurity and technology community together.</p>
          </div>
          <div className="mt-7 grid grid-cols-1 gap-5 md:grid-cols-2">
            {TAKE_PART.map((c) => (
              <article key={c.title} className="group grid overflow-hidden border border-black/10 bg-white sm:grid-cols-[0.9fr_1.1fr]">
                <div className="relative min-h-[220px] overflow-hidden bg-gn-800 sm:min-h-[280px]">
                  <Image src={settings[c.img]} alt="" fill className="object-cover transition-transform duration-500 group-hover:scale-[1.03]" sizes="(max-width: 768px) 100vw, 25vw" />
                </div>
                <div className="flex flex-col justify-center p-6 sm:p-7">
                  <p className="font-mono text-[12px] font-semibold tracking-[0.12em] text-accent">{c.number} / PARTICIPATE</p>
                  <h3 className="mt-3 font-serif text-[25px] font-semibold leading-tight text-black">{c.title}</h3>
                  <p className="mt-3 text-[14px] leading-relaxed text-gn-400">{c.text}</p>
                  <div className="mt-5"><Button variant="outline" size="sm" href={c.href}>{c.label}</Button></div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
