// Sign-in page, at /admin/sign-in.
import { SignInRoute } from '@mortar-kit/admin/router';
import { Title } from '@solidjs/meta';
import { getSignInMethods } from 'virtual:mortar';

export default function SignInPage() {
  return (
    <>
      <Title>Sign in · Mortar example</Title>
      <SignInRoute getMethods={getSignInMethods} />
    </>
  );
}
