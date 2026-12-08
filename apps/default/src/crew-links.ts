/* The manuals, menus and QR codes the Ops Manual already offered. They live here so the
   redesigned Crew Resources screens link to the very same documents, with nothing retyped. */

export type CrewManualLink = {
  id: string;
  title: string;
  detail: string;
  href?: string;
};

export type CrewMenuLink = {
  id: string;
  title: string;
  detail: string;
  /** Opens a web menu in a new tab. */
  viewHref?: string;
  /** Opens an in-app image viewer. */
  viewImage?: 'cocktail' | 'recipe';
  qrLabel: string;
  qrUrl: string;
};

export const CREW_MANUAL_LINKS: CrewManualLink[] = [
  {
    id: 'safety-ops',
    title: 'Crew Safety Operations',
    detail: 'Updated 7-9-2025 · 36 topics',
    href: 'https://files.taskade.com/space-files/8596488a-c2df-4a7d-bb0c-5bcfe359f287/original/Crew safety operations manual.pdf',
  },
  {
    id: 'employee-manual',
    title: 'Employee Manual',
    detail: 'Updated 12-6-2019 · 60 sections',
    href: 'https://files.taskade.com/space-files/bf0a137a-509d-4102-99b0-cbed62f35338/original/Boat Crew Manual.pdf',
  },
];

export const CREW_MENU_LINKS: CrewMenuLink[] = [
  {
    id: 'breakfast',
    title: 'Breakfast Menu',
    detail: 'Morning snorkel charter',
    viewHref: 'https://www.pacificwhale.org/tours/breakfast-tour/',
    qrLabel: 'Breakfast Menu',
    qrUrl: 'https://www.pacificwhale.org/tours/breakfast-tour/',
  },
  {
    id: 'lunch',
    title: 'Lunch Menu',
    detail: 'Midday charter service',
    viewHref: 'https://www.pacificwhale.org/tours/lunch-tour/',
    qrLabel: 'Lunch Menu',
    qrUrl: 'https://www.pacificwhale.org/tours/lunch-tour/',
  },
  {
    id: 'dinner',
    title: 'Dinner Menu',
    detail: 'Evening & sunset cruise',
    viewHref: 'https://www.pacificwhale.org/tours/dinner-tour/',
    qrLabel: 'Dinner Menu',
    qrUrl: 'https://www.pacificwhale.org/tours/dinner-tour/',
  },
  {
    id: 'cocktail',
    title: 'Cocktail Menu',
    detail: 'Malolo Sunset · 8 signature drinks',
    viewImage: 'cocktail',
    qrLabel: 'Cocktail Menu',
    qrUrl: 'https://files.taskade.com/space-files/f859a2c3-b5cb-47b7-bf41-0d3d80bb4859/original/37E9C565-FD34-43EF-AC76-F1DB0539F378.png',
  },
  {
    id: 'recipe',
    title: 'Crew Recipe Card',
    detail: 'Exact measures · build instructions',
    viewImage: 'recipe',
    qrLabel: 'Crew Recipe Card',
    qrUrl: 'https://files.taskade.com/space-files/91c32efa-a22f-43c0-9934-4aeadca6d533/original/F883F52D-A950-4926-B5F2-29672369547B.png',
  },
];
