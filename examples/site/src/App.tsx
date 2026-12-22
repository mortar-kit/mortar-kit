// The app inside Document.tsx: its router. Mortar provides content
// (useContent) and brick forms around it.
import { Loading } from 'solid-js';

import { Router } from './router.ts';
import './styles.css';

export default function App() {
  return <Router>{(props) => <Loading>{props.children}</Loading>}</Router>;
}
