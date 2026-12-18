import React, { lazy } from 'react';
import ReactDOM from 'react-dom/client';
import './index.scss';
import App from './App';
import ErrorPage from './errorPage';
import RequireAuth from './protectedRoute'
import reportWebVitals from './reportWebVitals';
import {
  createBrowserRouter,
  RouterProvider,
} from "react-router-dom";

// Each page loads when it is first visited, so the home page doesn't download the code for all of them
const Add = lazy(() => import('./components/add/add'))
const FutureRounds = lazy(() => import('./components/futureRounds/futureRounds'))
const CurrentRankings = lazy(() => import('./components/rankings/currentRankings'))
const ViewScorecards = lazy(() => import('./components/scorecards/scorecards'))
const AllRounds = lazy(() => import('./components/scorecards/allRounds'))
const About = lazy(() => import('./components/about/about'))
const Admin = lazy(() => import('./components/admin/admin'))
const Doink = lazy(() => import('./components/doink/doink'))
const UserDashboard = lazy(() => import('./components/userDashboard/userDashboard'))
const ManageLeague = lazy(() => import('./components/userDashboard/manageLeague'))
const Treasury = lazy(() => import('./components/treasury/treasury'))
const EditRound = lazy(() => import('./components/userDashboard/editRound'))
const SimulateRound = lazy(() => import('./components/userDashboard/simulateRound/simulateRound'))
const AboutDGM = lazy(() => import('./components/about/aboutDGM/aboutDGM'))
const Faq = lazy(() => import('./components/faq/faq'))
const Pricing = lazy(() => import('./components/pricing/pricing'))
const Terms = lazy(() => import('./components/legal/terms'))
const Privacy = lazy(() => import('./components/legal/privacy'))
const DiscCharger = lazy(() => import('./components/discCharger/discCharger'))
const Stats = lazy(() => import('./components/stats/stats'))
const DetailedRankings = lazy(() => import('./components/rankings/detailedRankings/detailedRankings'))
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
        path: "/stats",
        element: <Stats />,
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
