import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PortableText, type PortableTextBlock } from "next-sanity";
import { sanityClient } from "@/sanity/client";
import { Breadcrumbs } from "@/components/seo/Breadcrumbs";
import { Button } from "@/components/ui/Button";
import { CountdownTimer } from "@/components/events/CountdownTimer";
import { RsvpForm } from "@/components/events/RsvpForm";
import { SectionBar } from "@/components/magazine/SectionBar";
import { Kicker, SectionHeader, StoryCard } from "@/components/magazine/primitives";
import { ARTICLE_PROSE } from "@/components/magazine/Article";
import { formatStoryDate, getMagazineContent } from "@/lib/content";

interface EventDetail {
  title: string;
  type?: string;
  date: string;
  endDate?: string;
  location?: string;
  description?: PortableTextBlock[];
  thumbnailUrl?: string;
  capacity?: number;
  tagline?: string;
  price?: string;
  galleryUrls?: string[];
}

async function getEvent(slug: string): Promise<EventDetail | null> {
  try {
    return await sanityClient.fetch(
      `*[_type == "event" && slug.current == $slug][0]{
        title, type, date, endDate, location, description, capacity, tagline, price,
        "thumbnailUrl": thumbnail.asset->url,
        "galleryUrls": galleryImages[].asset->url
      }`,
      { slug }
    );
  } catch {
    return null;
  }
}

export async function generateStaticParams() {
  try {
    const slugs: { slug: string }[] = await sanityClient.fetch(`*[_type == "event"]{ "slug": slug.current }`);
    return slugs.map((s) => ({ slug: s.slug }));
  } catch {
    return [];
  }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const event = await getEvent(slug);
  if (!event) return { title: "Event Not Found" };
  return {
    title: `${event.title.trim()} — Traverse Events`,
    description: event.tagline || `${event.title.trim()} — a Traverse Minds Africa event.`,
    openGraph: event.thumbnailUrl ? { images: [event.thumbnailUrl] } : undefined,
  };
}

const TZ = "Africa/Kampala";
const hasStarted = (iso: string) => new Date(iso).getTime() < Date.now();

export default async function EventPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [event, { upcomingEvents, pastEvents }] = await Promise.all([getEvent(slug), getMagazineContent()]);
  if (!event) notFound();

  const href = `/events/${slug}`;
  const title = event.title.trim();
  const start = new Date(event.date);
  const isPast = hasStarted(event.date);
  const format = event.type ? event.type.charAt(0).toUpperCase() + event.type.slice(1) : undefined;
  const facts = [
    { label: "Date", value: start.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: TZ }) },
    event.date.includes("T") ? { label: "Time", value: `${start.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ })} EAT` } : null,
    event.location ? { label: "Venue", value: event.location } : null,
    format ? { label: "Format", value: format } : null,
    event.capacity ? { label: "Capacity", value: `${event.capacity} seats, by invitation` } : null,
    event.price ? { label: "Price", value: event.price } : null,
  ].filter(Boolean) as { label: string; value: string }[];
  const others = [...upcomingEvents, ...pastEvents].filter((e) => e.href !== href);

  return (
    <>
      <SectionBar />
      <article>
        <header className="container-max pt-8">
          <Breadcrumbs items={[{ name: "Home", href: "/" }, { name: "Events", href: "/events" }, { name: title, href }]} />

          <div className="mt-7 grid overflow-hidden border border-black/10 bg-white lg:grid-cols-[1.1fr_0.9fr]">
            <div className="flex flex-col justify-center px-6 py-9 sm:px-10 sm:py-12 lg:px-12 lg:py-14">
              <Kicker>{isPast ? "Traverse Events · Event archive" : "Traverse Events · Registration open"}{format ? ` · ${format}` : ""}</Kicker>
              <h1 className="mt-4 font-serif text-[38px] font-semibold leading-[1.05] tracking-[-0.02em] text-black sm:text-[50px] lg:text-[56px]">{title}</h1>
              {event.tagline && <p className="mt-5 max-w-2xl text-[18px] leading-relaxed text-gn-400 sm:text-[20px]">{event.tagline}</p>}
              <div className="mt-7 flex flex-wrap items-center gap-3">
                {!isPast && <Button variant="primary" size="lg" href="#rsvp">Reserve your seat <span aria-hidden="true">→</span></Button>}
                <Link href="/events" className="inline-flex min-h-11 items-center px-2 text-[14px] font-semibold text-black underline decoration-black/30 underline-offset-4 transition-colors hover:text-accent hover:decoration-accent">All events</Link>
              </div>
              {isPast && <p className="mt-7 inline-flex w-fit items-center gap-2 border-l-2 border-accent bg-gn-900 px-4 py-3 text-[14px] font-medium text-gn-400">This event has concluded.</p>}
            </div>

            <aside className="flex flex-col bg-gn-900 p-6 sm:p-8 lg:p-9" aria-label="Event details">
              <div className="flex items-center justify-between border-b border-black/10 pb-4">
                <p className="font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-gn-400">Event information</p>
                <span className={`inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.1em] ${isPast ? "text-gn-500" : "text-accent-ink"}`}>
                  <span className={`h-2 w-2 rounded-full ${isPast ? "bg-gn-500" : "bg-accent"}`} aria-hidden="true" />{isPast ? "Past event" : "Upcoming"}
                </span>
              </div>
              <dl className="mt-1">
                {facts.map((fact) => (
                  <div key={fact.label} className="grid grid-cols-[82px_1fr] gap-4 border-b border-black/10 py-3.5 sm:grid-cols-[100px_1fr]">
                    <dt className="pt-0.5 text-[11px] font-bold uppercase tracking-[0.1em] text-gn-500">{fact.label}</dt>
                    <dd className="text-[14px] leading-relaxed text-black sm:text-[15px]">{fact.value}</dd>
                  </div>
                ))}
              </dl>
              {!isPast && <p className="mt-auto pt-5 text-[13px] leading-relaxed text-gn-500">Register your interest and our team will confirm your place.</p>}
            </aside>
          </div>
        </header>

        <figure className="container-max mt-5 sm:mt-7">
          <div className="relative aspect-[16/9] max-h-[680px] overflow-hidden bg-[linear-gradient(135deg,#212429_0%,#313439_58%,#c43a00_160%)] sm:aspect-[2/1]">
            {event.thumbnailUrl && <Image src={event.thumbnailUrl} alt={title} fill priority className="object-cover" sizes="(max-width: 1280px) 100vw, 1240px" />}
            <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" aria-hidden="true" />
            <figcaption className="absolute bottom-4 left-4 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-white sm:bottom-6 sm:left-6">{formatStoryDate(event.date)}{event.location ? ` · ${event.location}` : ""}</figcaption>
          </div>
        </figure>

        {event.description?.length ? (
          <section className="container-max py-12 sm:py-16">
            <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-16">
              <div className="mx-auto w-full max-w-[740px] lg:mx-0">
                <Kicker>About the event</Kicker>
                <div className={`mt-5 ${ARTICLE_PROSE}`}><PortableText value={event.description} /></div>
              </div>
              <aside className="h-fit border-t-2 border-black pt-3 lg:sticky lg:top-8">
                <p className="font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-black">At a glance</p>
                <p className="mt-4 font-serif text-[22px] font-semibold leading-tight text-black">Ideas, insight and connection.</p>
                <p className="mt-2 text-[14px] leading-relaxed text-gn-400">Traverse events convene the people working to make Africa&apos;s digital future safer and more inclusive.</p>
              </aside>
            </div>
          </section>
        ) : null}

        {!isPast && (
          <section id="rsvp" className="scroll-mt-20 bg-gn-900">
            <div className="container-max grid gap-10 py-12 sm:py-16 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
              <div>
                <Kicker>Join us</Kicker>
                <h2 className="mt-3 font-serif text-[34px] font-semibold leading-tight text-black sm:text-[42px]">Reserve your seat.</h2>
                <p className="mt-4 max-w-md text-[15px] leading-relaxed text-gn-400">
                  {event.capacity ? `Spaces are limited to ${event.capacity} guests.` : "Spaces are limited."} Submit your details and we&apos;ll confirm within 48 hours.
                </p>
                <div className="mt-7 overflow-hidden bg-[#212429] p-5 sm:p-6">
                  <p className="mb-4 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-white/70">Time remaining</p>
                  <CountdownTimer targetDate={event.date} />
                </div>
              </div>
              <div className="border border-black/10 bg-white p-5 sm:p-8">
                <RsvpForm eventTitle={title} />
              </div>
            </div>
          </section>
        )}

        {event.galleryUrls && event.galleryUrls.length > 0 && (
          <section className="container-max py-12 sm:py-14">
            <SectionHeader title="Moments from the event" />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {event.galleryUrls.map((url, i) => (
                <div key={url} className="relative aspect-square overflow-hidden bg-gn-800">
                  <Image src={url} alt={`${title}, photo ${i + 1}`} fill className="object-cover transition-transform duration-500 hover:scale-[1.03]" sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw" />
                </div>
              ))}
            </div>
          </section>
        )}
      </article>

      {others.length > 0 && (
        <section className="border-t border-black/10 bg-white">
          <div className="container-max py-12 sm:py-14">
            <SectionHeader title="More events" href="/events" linkLabel="All events" />
            <div className="grid grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {others.slice(0, 3).map((story) => <StoryCard key={story.href} story={story} />)}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
