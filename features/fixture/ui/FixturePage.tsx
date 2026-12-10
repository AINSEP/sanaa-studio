import type { ModulePageProps } from '@sanaa/contracts';

/** The fixture's module page, served at /modules/fixture/overview while the module is installed. */
export function FixturePage({ host }: ModulePageProps) {
  const { t } = host;
  return <section className="page fixture-page">
    <h1>{t('Fixture overview')}</h1>
    <p>{t('This development module adds this page, a canvas inspector panel and one read-only tool.')}</p>
  </section>;
}
