import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.scss';
import App from './App';
import Add from './components/add/add'
import FutureRounds from './components/futureRounds/futureRounds'
import CurrentRankings from './components/rankings/currentRankings'
import ViewScorecards from './components/scorecards/scorecards'
import AllRounds from './components/scorecards/allRounds'
import About from './components/about/about'
import Admin from './components/admin/admin'
import Doink from './components/doink/doink'
import UserDashboard from './components/userDashboard/userDashboard'
import ManageLeague from './components/userDashboard/manageLeague';
import Treasury from './components/treasury/treasury';
import EditRound from './components/userDashboard/editRound'
import SimulateRound from './components/userDashboard/simulateRound/simulateRound';
import AboutDGM from './components/about/aboutDGM/aboutDGM';
import Faq from './components/faq/faq';
import Pricing from './components/pricing/pricing';
import Terms from './components/legal/terms';
import Privacy from './components/legal/privacy';
import DiscCharger from './components/discCharger/discCharger';
import ErrorPage from './errorPage';
import RequireAuth from './protectedRoute'
import reportWebVitals from './reportWebVitals';
import {
  createBrowserRouter,
  RouterProvider,
} from "react-router-dom";
import DetailedRankings from './components/rankings/detailedRankings/detailedRankings';

const root = ReactDOM.createRoot(
  document.getElementById('root') as HTMLElement
);

const router = createBrowserRouter([
  {
    path: "/",
    element: <App />,
    errorElement: <ErrorPage />,
    children: [
      {
        path: "/about",
        element: <AboutDGM />,
      },
      {
        path: "/faq",
        element: <Faq />,
      },
      {
        path: "/pricing",
        element: <Pricing />,
      },
      {
        path: "/terms",
        element: <Terms />,
      },
      {
        path: "/privacy",
        element: <Privacy />,
      },
      {
        path: "/aboutLeague",
        element: <About />,
      },
      {
        path: "/add",
        element: <Add />,
      },
      {
        path: "/rounds",
        element: <FutureRounds />,
      },
      {
        path: "/scorecards",
        element: <ViewScorecards />,
      },
      {
        path: "/scorecards/seasons",
        element: <AllRounds />,
      },
      {
        path: "/rankings",
        element: <CurrentRankings />,
      },
      {
        path: "/rankings/detailedRankings",
        element: <DetailedRankings />,
      },
      {
        path: "/admin",
        element: <RequireAuth><Admin /></RequireAuth>,
      },
      {
        path: "/doink",
        element: <Doink />,
      },
      {
        path: "/discCharger",
        element: <DiscCharger />,
      },
      {
        path: "/dashboard",
        element: <UserDashboard />,
      },
      {
        path: "/dashboard/manageLeague",
        element: <ManageLeague />,
      },
      {
        path: "/dashboard/treasury",
        element: <Treasury />,
      },
      {
        path: "/dashboard/manageLeague/editRound",
        element: <EditRound />,
      },
      {
        path: "/dashboard/simulateRound",
        element: <SimulateRound />,
      },
    ]
  },
])

root.render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>
);

// If you want to start measuring performance in your app, pass a function
// to log results (for example: reportWebVitals(console.log))
// or send to an analytics endpoint. Learn more: https://bit.ly/CRA-vitals
reportWebVitals();
