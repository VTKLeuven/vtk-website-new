"use client";

import { useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { groupCourses, searchCourses, type CourseOption } from "@/lib/discord/courseSearch";

/**
 * Losse vakken kiezen uit een lijst van zo'n 300. De gekozen vakken staan bovenaan
 * en blijven staan terwijl je zoekt; in de lijst zelf verspringt niets als je iets
 * aanvinkt. De keuze gaat via verborgen velden mee met het formulier errond, want
 * een vak dat de zoekterm wegfiltert, moet ook bewaard blijven.
 */
export function CoursePicker({ courses, initial, max, nl }: { courses: CourseOption[]; initial: string[]; max: number; nl: boolean }) {
  const [chosen, setChosen] = useState(() => initial.filter((id) => courses.some((course) => course.id === id)));
  const [query, setQuery] = useState("");
  const countRef = useRef<HTMLParagraphElement>(null);
  const byId = useMemo(() => new Map(courses.map((course) => [course.id, course])), [courses]);
  const groups = useMemo(() => groupCourses(searchCourses(courses, query)), [courses, query]);
  const atMax = chosen.length >= max;

  function toggle(id: string) {
    setChosen((current) => (current.includes(id) ? current.filter((other) => other !== id) : current.length < max ? [...current, id] : current));
  }

  return (
    <div className="space-y-3">
      <p ref={countRef} tabIndex={-1} aria-live="polite" className="text-sm font-medium outline-none">
        {nl ? `Gekozen: ${chosen.length} van ${max}` : `Picked: ${chosen.length} of ${max}`}
      </p>
      {chosen.length > 0 ? (
        <ul className="flex max-h-44 flex-wrap gap-2 overflow-y-auto">
          {chosen.map((id) => {
            const course = byId.get(id);
            if (!course) return null;
            return (
              <li key={id} className="min-w-0 max-w-full">
                <input type="hidden" name="channel" value={id} />
                <button
                  type="button"
                  title={course.category}
                  aria-label={nl ? `${course.label} weghalen` : `Remove ${course.label}`}
                  className="flex max-w-full items-center gap-1.5 rounded-full bg-vtk-blue px-3 py-1 text-left text-sm text-white hover:opacity-85"
                  onClick={() => {
                    toggle(id);
                    // De knop verdwijnt; zonder dit begint wie met het toetsenbord werkt weer bovenaan de pagina.
                    countRef.current?.focus({ preventScroll: true });
                  }}
                >
                  <span className="min-w-0 break-words">{course.label}</span>
                  <X aria-hidden="true" size={14} className="shrink-0" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="overflow-hidden rounded-lg border border-vtk-blue/20 focus-within:border-vtk-blue">
        <div className="flex items-center gap-2 border-b border-vtk-blue/20 px-3">
          <Search aria-hidden="true" size={16} className="shrink-0 opacity-60" />
          <input
            type="search"
            autoComplete="off"
            aria-label={nl ? "Zoek een vak" : "Search for a course"}
            placeholder={nl ? "Zoek een vak of richting" : "Search for a course or programme"}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            // Enter zou anders het hele formulier opslaan.
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
            className="w-full min-w-0 border-0 bg-transparent py-2.5 text-base shadow-none! outline-none! sm:text-sm"
          />
        </div>
        <div className="max-h-80 overflow-y-auto overscroll-contain">
          {groups.map(([category, items]) => (
            <div key={category} role="group" aria-label={category}>
              <p className="sticky top-0 border-b border-vtk-blue/10 bg-white px-3 py-1.5 text-xs font-semibold text-vtk-body">{category}</p>
              {items.map((course) => {
                const on = chosen.includes(course.id);
                const disabled = !on && (course.full || atMax);
                return (
                  <label
                    key={course.id}
                    className={`flex min-w-0 items-center gap-3 px-3 py-2 text-sm ${on ? "bg-vtk-blue/10 font-medium" : ""} ${disabled ? "opacity-50" : "cursor-pointer hover:bg-vtk-blue/5"}`}
                  >
                    <input type="checkbox" className="shrink-0" checked={on} disabled={disabled} onChange={() => toggle(course.id)} />
                    <span className="min-w-0 break-words">
                      {course.label}
                      {course.full && !on ? (nl ? " (vol)" : " (full)") : ""}
                    </span>
                  </label>
                );
              })}
            </div>
          ))}
          {groups.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-vtk-body">{nl ? `Geen vak gevonden voor "${query.trim()}".` : `No course found for "${query.trim()}".`}</p>
          ) : null}
        </div>
      </div>
      {atMax ? (
        <p className="text-sm text-vtk-body">
          {nl ? `Je hebt er ${max} gekozen. Haal er een weg, of neem "Alle vakken" hierboven.` : `You picked ${max}. Remove one, or take "Alle vakken" above.`}
        </p>
      ) : null}
    </div>
  );
}
