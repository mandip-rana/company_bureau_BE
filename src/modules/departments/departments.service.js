const { requireId } = require('../../shared/utils/id.util.js');
const departmentRepo = require('../../database/repositories/department.repository');
const userRepo = require('../../database/repositories/user.repository');

/** List all departments (exposed as "departments" for backward compatibility). */
async function list() {
  return departmentRepo.list();
}

/** Get department by id and its agents (users with role agent or admin). */
async function getAgentsByDepartmentId(departmentId) {
  const id = requireId(departmentId, 'department_id');
  const department = await departmentRepo.findById(id);
  if (!department) return null;
  // Query agents directly to avoid relying on listForManagement shape + to ensure users.role fallback works.
  const users = await userRepo.listAgents({ department_id: id });
  const agents = users.map((u) => ({
      id: u.id,
      email: u.email,
      role: u.role,
      firstName: u.first_name,
      lastName: u.last_name,
      isActive: u.isActive ?? u.is_active,
      createdAt: u.createdAt,
      departmentId: u.departmentId ?? null,
      departmentName: u.departmentName ?? null,
    }));
  return { department, agents };
}

/** List all users with role agent, with department info. */
async function listAllAgents() {
  const users = await userRepo.listAgents({});
  const agents = users.map((u) => ({
      id: u.id,
      email: u.email,
      role: u.role,
      firstName: u.first_name,
      lastName: u.last_name,
      isActive: u.isActive ?? u.is_active,
      createdAt: u.createdAt,
      departmentId: u.departmentId ?? null,
      departmentName: u.departmentName ?? null,
    }));
  return agents;
}

module.exports = { list, getAgentsByDepartmentId, listAllAgents };
