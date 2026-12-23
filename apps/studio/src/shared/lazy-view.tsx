import { lazy, Suspense, type ComponentType } from 'react';
import { useT } from '@jini-ai/ui';
import { Button } from '@jini-ai/ui-kit/react';

import { useNoControls } from '../shell/page-slots.js';

type ViewModule<Props> = { default: ComponentType<Props> };

export function lazyView<Props extends object>(name: string, load: () => Promise<ViewModule<Props>>, loading = 'Loading page') {
  return makeLazyView({ name, loading, failure: ViewLoadFailure }, load);
}

export function lazyWorkspace<Props extends object>(name: string, load: () => Promise<ViewModule<Props>>) {
  return makeLazyView({ name, loading: 'Loading page', failure: WorkspaceLoadFailure }, load);
}

function makeLazyView<Props extends object>({ name, loading, failure }: {
  name: string; loading: string; failure: ComponentType<Props>;
}, load: () => Promise<ViewModule<Props>>) {
  const View = lazy(async () => {
    try {
      return await load();
    } catch (error) {
      console.error('Studio could not load ' + name, error instanceof Error ? error.message : String(error));
      return { default: failure };
    }
  });
  return function LazyView(props: Props) {
    const t = useT();
    return <Suspense fallback={<p className="inspector-hint" role="status">{t(loading)}</p>}>
      <View {...props}/>
    </Suspense>;
  };
}

function ViewLoadFailure() {
  const t = useT();
  // A fresh document clears cached import failures and requests the current hashed asset URLs.
  return <div className="jini-kit-error" role="alert">
    <p className="jini-kit-error-text">{t('This part of Studio could not load.')}</p>
    <Button type="button" onPress={() => window.location.reload()}>{t('Reload Studio to retry')}</Button>
  </div>;
}

function WorkspaceLoadFailure() {
  useNoControls(true);
  return <ViewLoadFailure/>;
}
