/** Wat de keuzelijst op `/discord` van een vakkanaal nodig heeft; apart van `courseChannels`, dat server-only is. */
export type CourseOption = { id: string; label: string; category: string; full: boolean };

/** Zonder accenten, hoofdletters en leestekens, zodat "po 1a" ook "PO-1A" vindt. */
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ");
}

/** Eerst op de naam van het vak; past er geen, dan op de categorie ("elektrotechniek" toont heel die POC). */
export function searchCourses(courses: readonly CourseOption[], query: string): readonly CourseOption[] {
  const words = fold(query).split(" ").filter(Boolean);
  if (words.length === 0) return courses;
  const matches = (text: string) => {
    const folded = fold(text);
    return words.every((word) => folded.includes(word));
  };
  const byName = courses.filter((course) => matches(course.label));
  return byName.length > 0 ? byName : courses.filter((course) => matches(`${course.label} ${course.category}`));
}

export function groupCourses(courses: readonly CourseOption[]): [category: string, courses: CourseOption[]][] {
  const groups = new Map<string, CourseOption[]>();
  for (const course of courses) {
    const group = groups.get(course.category);
    if (group) group.push(course);
    else groups.set(course.category, [course]);
  }
  return [...groups];
}
