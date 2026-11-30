import { BrowserRouter, Route, Routes } from 'react-router-dom';
import WorkerPortal from './worker/WorkerPortal';
import LandingPage from './pages/LandingPage';
import NotFoundPage from './pages/NotFoundPage';
import ManagerPortal from './manager/ManagerPortal';
import ManagerDashboard from './manager/ManagerDashboard';
import IncidentList from './manager/IncidentList';
import IncidentDetail from './manager/IncidentDetail';
import './App.css';

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/worker" element={<WorkerPortal />} />
        <Route path="/manager" element={<ManagerPortal />}>
          <Route index element={<ManagerDashboard />} />
          <Route path="incidents" element={<IncidentList />} />
          <Route path="incidents/:incidentId" element={<IncidentDetail />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
