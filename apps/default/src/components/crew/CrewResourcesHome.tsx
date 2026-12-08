import { useEffect } from 'react';
import { CREW_RESOURCES, type CrewResourceId } from '@/config/crewResourcesHome';
import { CREW_TILE_GRID, CrewButton, CrewScreenShell, CrewSectionNote } from './crewSurface';

type Props = {
  onBack: () => void;
  onOpen: (id: CrewResourceId) => void;
};

/**
 * Crew Resources home, drawn as the Maintenance home screen:
 *
 * - the same navy FROG OS header, with one Back control
 * - a numbered heading, then large filled buttons in the action colours
 * - one column on a phone, two from iPad width up
 *
 * Every button opens a screen that already exists, so this screen holds no data
 * and changes nothing.
 */
export function CrewResourcesHome({ onBack, onOpen }: Props) {
  useEffect(() => {
    document.title = 'Frog OS Crew Resources';
  }, []);

  return (
    <CrewScreenShell
      title="Crew Resources"
      backLabel="the Frog OS dashboard"
      onBack={onBack}
      documentTitle="Frog OS Crew Resources"
    >
      <section aria-labelledby="crew-step">
        <h2 id="crew-step" className="text-[19px] font-black tracking-tight" style={{ color: '#12294A' }}>
          What Do You Need?
        </h2>
        <CrewSectionNote>Procedures, boat details and crew references, all in one place.</CrewSectionNote>

        <ul className={`mt-3.5 ${CREW_TILE_GRID}`} role="list">
          {CREW_RESOURCES.map((resource) => {
            const Icon = resource.icon;
            return (
              <li key={resource.id}>
                <CrewButton
                  label={resource.label}
                  detail={resource.detail}
                  color={resource.color}
                  shade={resource.shade}
                  icon={<Icon size={24} strokeWidth={2.3} />}
                  onClick={() => onOpen(resource.id)}
                />
              </li>
            );
          })}
        </ul>
      </section>
    </CrewScreenShell>
  );
}
