const path = require('path')
const { randomInt } = require('crypto')

require('dotenv').config({ path: path.resolve(__dirname, '../../.env.local') })

const { findAddressesByPostcode } = require('../services/os-places')
const { findCompanyByNumber } = require('../services/companies-house')
const countries = require('../data/countries')
const services = require('../data/v2/services')
const fallbackAddressLines = ['123 Example Street', 'London', 'SW1A 1AA', 'United Kingdom']
const sensitiveFields = [
	'password', 'confirm-password', 'loginPassword', 'emailCode', 'code',
	'authenticatorCode', 'loginTextCode', 'loginAuthenticatorCode'
]
const text = value => typeof value === 'string' ? value.trim() : ''
const getFullName = data => text(data.fullName) || [text(data.firstName), text(data.lastName)].filter(Boolean).join(' ')
const hasExistingOrganisations = data => text(data.email).toLowerCase() === 'test@test.com'
const selections = value => (value === undefined ? [] : Array.isArray(value) ? value : [value])
	.filter(item => item !== '_unchecked')
const isUKPostcode = value => /^(GIR0AA|[A-Z][A-HJ-Y]?\d[A-Z\d]?\d[ABD-HJLNP-UW-Z]{2})$/i.test(value.replace(/\s+/g, ''))

const getData = req => {
	if (req.organisationEditData) return req.organisationEditData
	if (!req.session.data) {
		req.session.data = {}
	}

	return req.session.data
}

const resetRegistration = (data, keepEntry = true) => {
	const retainedFields = ['theme', 'loginMethod']
	if (keepEntry) retainedFields.push('entryPoint', 'candidateServiceName', 'candidateServicePath')
	for (const field of Object.keys(data)) {
		if (!retainedFields.includes(field)) delete data[field]
	}
}

const getOrganisationDisplay = data => {
	if (data.organisationDetailsRoute === 'companies-house' &&
		data.organisationIsCorrect === 'yes' &&
		data.companiesHouseDetails) {
		const address = data.companiesHouseDetails.address || {}
		const addressLines = [
			address.care_of,
			address.po_box,
			address.address_line_1,
			address.address_line_2,
			address.locality,
			address.region,
			address.postal_code,
			address.country
		].filter(Boolean)

		return {
			name: data.companiesHouseDetails.name,
			addressLines: addressLines.length ? addressLines : fallbackAddressLines
		}
	}

	let addressLines = []
	if (data.organisationAddressRoute === 'manual-international') {
		addressLines = [
			data.internationalAddressLine1,
			data.internationalAddressLine2,
			data.internationalTown,
			data.internationalPostcode,
			data.internationalCountry
		].filter(Boolean)
	} else if (data.organisationAddressRoute === 'manual-uk') {
		addressLines = [
			data.addressLine1,
			data.addressLine2,
			data.addressTown,
			data.addressPostcode
		].filter(Boolean)
	} else if (data.organisationAddressRoute === 'os-places') {
		addressLines = (data.selectedOrganisationAddress || '')
			.split(',')
			.map(line => line.trim())
			.filter(Boolean)
		const normalizedAddressLines = addressLines.map(line => line.replace(/\s/g, '').toUpperCase())
		const normalizedPostcode = (data.organisationPostcode || '').replace(/\s/g, '').toUpperCase()
		if (normalizedPostcode && !normalizedAddressLines.includes(normalizedPostcode)) {
			addressLines.push(data.organisationPostcode)
		}
	} else {
		addressLines = fallbackAddressLines
	}

	return {
		name: data.organisationName || 'Test organisation',
		addressLines
	}
}

const editableOrganisationPages = ['organisation-name', 'organisation-address',
	'international-organisation-address', 'registry-number', 'organisation-description',
	'organisation-type', 'devolved-regulations']
const editableOrganisationFields = [
	'organisationName', 'registryNumber', 'organisationDescription', 'organisationType',
	'devolvedRegulations', 'organisationAddressRoute', 'selectedOrganisationAddress',
	'addressLine1', 'addressLine2', 'addressTown', 'addressPostcode',
	'internationalAddressLine1', 'internationalAddressLine2', 'internationalTown',
	'internationalPostcode', 'internationalCountry'
]
const organisationEditValues = data => Object.fromEntries(editableOrganisationFields
	.filter(field => Object.hasOwn(data, field))
	.map(field => [field, structuredClone(data[field])]))
const isOrganisationEdit = req => req.query.editOrganisation === 'true' &&
	editableOrganisationPages.includes(req.path.split('/').pop())

const renderPage = (req, res, view, pageId, additionalData = {}) => {
	const data = additionalData.data || getData(req)
	const phoneEnding = data.phoneNumber
		? String(data.phoneNumber).slice(-4)
		: pageId === 'check-your-phone' ? '1234' : ''

	res.render(view, {
		version: 'v2',
		pageId,
		editingOrganisation: isOrganisationEdit(req),
		editingName: pageId === 'enter-your-name' && req.query.from === 'check-answers',
		data,
		summaryData: data,
		userFullName: getFullName(data),
		services,
		organisationDisplay: getOrganisationDisplay(data),
		phoneEnding,
		errors: {},
		errorList: [],
		backUrl: data.matchingOrganisationSource === 'companies-house'
			? '/v2/registration/companies-house-check'
			: '/v2/registration/organisation-name',
		countryItems: [
			{ value: '', text: 'Choose a country', selected: !data.internationalCountry },
			...countries.map(country => ({ ...country, selected: country.value === data.internationalCountry }))
		],
		...additionalData
	})
}

const redirectAfterPost = (req, res, pageId, nextPage, oneLoginPage = false) => {
	const data = getData(req)
	if (pageId === 'reset-password' &&
		data.entryPoint === 'candidate' && data.candidateServiceName === 'RMI') {
		data.rmiSignedIn = true
		return res.redirect('/v2/candidates/rmi')
	}
	if (pageId === 'reset-password' &&
		data.entryPoint === 'candidate' && data.candidateServiceName === 'Digital Foundation') {
		data.digitalFoundationSignedIn = true
		return res.redirect('/v2/candidates/digital-foundation')
	}
	if (pageId === 'reset-password' &&
		data.entryPoint === 'candidate' && data.candidateServiceName === 'Digital Marketplace') {
		data.digitalMarketplaceSignedIn = true
		return res.redirect('/v2/candidates/digital-marketplace')
	}
	if (pageId === 'reset-password' &&
		data.entryPoint === 'candidate' && data.candidateServiceName === 'Kahootz') {
		data.kahootzSignedIn = true
		return res.redirect('/v2/candidates/kahootz')
	}
	if (pageId === 'reset-password' &&
		data.entryPoint === 'candidate' && data.candidateServiceName === 'Fleet Portal') {
		data.fleetPortalSignedIn = true
		return res.redirect('/v2/candidates/fleet-portal')
	}
	if (hasExistingOrganisations(getData(req)) &&
		(['enter-your-name', 'continue-service'].includes(nextPage) ||
			(oneLoginPage && nextPage === 'account-created'))) {
		return res.redirect('/v2/registration/select-your-organisation')
	}
	if (isOrganisationEdit(req)) {
		req.session.organisationEditDraft = organisationEditValues(getData(req))
		return res.redirect('/v2/edit-organisation-details')
	}
	getData(req).previousPage = pageId
	res.redirect(nextPage === 'home' ? '/v2/registration' : `/v2/registration/${oneLoginPage ? 'one-login/' : ''}${nextPage}`)
}

const renderValidationErrors = (req, res, pageId, messages, inputIds = {}) => {
	const errors = {}
	const errorList = []
	for (const [field, message] of Object.entries(messages)) {
		errors[field] = { text: message }
		errorList.push({ text: message, href: `#${inputIds[field] || field}` })
	}
	return renderPage(req, res, `v2/registration/${pageId}`, pageId.split('/').pop(), { errors, errorList })
}

module.exports = router => {
	router.use((req, res, next) => {
		const editPage = isOrganisationEdit(req)
		const editSummary = req.path === '/v2/edit-organisation-details'
		if (!editPage && !editSummary) {
			delete req.session.organisationEditDraft
			return next()
		}
		const data = getData(req)
		if (!req.session.organisationEditDraft) {
			if (req.method === 'POST') return res.redirect('/v2/organisation-home')
			req.session.organisationEditDraft = organisationEditValues(data)
		}
		req.organisationEditData = { ...data }
		for (const field of editableOrganisationFields) delete req.organisationEditData[field]
		Object.assign(req.organisationEditData, structuredClone(req.session.organisationEditDraft))
		// Underscore-prefixed form names bypass the Kit's automatic session storage.
		if (editPage && req.method === 'POST') req.body = (req.body || {})._organisationEdit || {}
		next()
	})

	router.use((req, res, next) => {
		if (req.method !== 'POST') return next()
		const match = req.path.match(/^\/v2\/registration\/((?:(?:one-login|auth0)\/)?[^/]+)\/?$/)
		if (!match) return next()
		const data = getData(req)
		// The Prototype Kit stores POST bodies before these routes run.
		for (const field of sensitiveFields) {
			delete data[field]
			if (res.locals.data) delete res.locals.data[field]
		}
		next()
	})

	router.get('/v2', (req, res) => res.redirect('/v2/registration'))

	router.get('/v2/setup', (req, res) => renderPage(req, res, 'v2/setup', 'setup'))
	router.post('/v2/setup', (req, res) => {
		const data = getData(req)
		const loginMethod = text((req.body || {}).loginMethod)
		const errors = {}
		if (!['one-login', 'auth0'].includes(loginMethod)) {
			errors.loginMethod = { text: 'Select a login method' }
		}
		if (Object.keys(errors).length) {
			return renderPage(req, res, 'v2/setup', 'setup', {
				errors,
				errorList: Object.entries(errors).map(([field, error]) => ({ text: error.text, href: `#${field}` }))
			})
		}
		data.loginMethod = loginMethod
		resetRegistration(data, false)
		res.redirect('/')
	})

	router.get('/v2/registration/sign-up-start', (req, res) => {
		const data = getData(req)
		const provider = data.loginMethod === 'auth0' ? 'auth0' : 'one-login'
		if (provider === 'auth0' && data.entryPoint === 'idam') {
			resetRegistration(data)
			data.accountAction = 'create-account'
			data.previousPage = 'home'
			return res.redirect('/v2/registration/auth0/create-email')
		}
		if (provider === 'one-login') return res.redirect('/v2/registration/sign-in-options')
		res.redirect(`/v2/registration/${provider}/sign-up-start`)
	})

	router.get('/v2/registration/sign-in-options', (req, res) => renderPage(req, res, 'v2/registration/sign-in-options', 'sign-in-options'))
	router.get('/v2/services', (req, res) => renderPage(req, res, 'v2/services', 'services'))

	router.get('/v2/registration', (req, res) => {
		const data = getData(req)
		data.entryPoint = 'idam'
		delete data.candidateServiceName
		delete data.candidateServicePath
		if (!data.previousPage) {
			data.previousPage = 'home'
		}
		res.render('v2/registration/index', { version: 'v2' })
	})

	router.get('/v2/home', (req, res) => res.redirect('/v2/registration'))
	router.get('/v2/registration/home', (req, res) => res.redirect('/v2/registration'))

	router.get('/v2/candidates/fleet-portal/launch', (req, res) => {
		getData(req).fleetPortalSignedIn = true
		res.redirect('/v2/candidates/fleet-portal')
	})

	router.get('/v2/candidates/fleet-portal/sign-out', (req, res) => {
		delete getData(req).fleetPortalSignedIn
		res.redirect('/v2/candidates/fleet-portal')
	})

	router.get('/v2/candidates/kahootz', (req, res) => renderPage(req, res, 'v2/candidates/kahootz', 'kahootz'))

	router.get('/v2/candidates/rmi', (req, res) => renderPage(req, res, 'v2/candidates/rmi', 'rmi'))

	router.get('/v2/candidates/rmi/login', (req, res) => {
		const data = getData(req)
		data.entryPoint = 'candidate'
		data.candidateServiceName = 'RMI'
		data.candidateServicePath = '/v2/candidates/rmi'
		data.previousPage = 'home'
		res.redirect('/v2/registration/sign-up-start')
	})

	router.get('/v2/candidates/rmi/launch', (req, res) => {
		getData(req).rmiSignedIn = true
		res.redirect('/v2/candidates/rmi')
	})

	router.get('/v2/candidates/rmi/sign-out', (req, res) => {
		delete getData(req).rmiSignedIn
		res.redirect('/v2/candidates/rmi')
	})

	router.get('/v2/candidates/digital-foundation', (req, res) => renderPage(req, res, 'v2/candidates/digital-foundation', 'digital-foundation'))

	for (const framework of [
		'facilities-management/RM6232',
		'management-consultancy/RM6309',
		'legal-panel-for-government/RM6360',
		'supply-teachers/RM6376',
		'facilities-management/RM6378',
		'legal-services/RM6374'
	]) {
		const frameworkId = framework.split('/')[1].toLowerCase()
		router.get([
			`/v2/candidates/digital-foundation/${framework}`,
			`/v2/candidates/digital-foundation/${framework}/start`
		], (req, res) => renderPage(req, res, `v2/candidates/digital-foundation/${frameworkId}`, frameworkId))
	}

	router.get('/v2/candidates/digital-foundation/login', (req, res) => {
		const data = getData(req)
		data.entryPoint = 'candidate'
		data.candidateServiceName = 'Digital Foundation'
		data.candidateServicePath = '/v2/candidates/digital-foundation'
		data.previousPage = 'home'
		res.redirect('/v2/registration/sign-up-start')
	})

	router.get('/v2/candidates/digital-foundation/launch', (req, res) => {
		getData(req).digitalFoundationSignedIn = true
		res.redirect('/v2/candidates/digital-foundation')
	})

	router.get('/v2/candidates/digital-foundation/sign-out', (req, res) => {
		delete getData(req).digitalFoundationSignedIn
		res.redirect('/v2/candidates/digital-foundation')
	})

	router.get('/v2/candidates/digital-marketplace', (req, res) => renderPage(req, res, 'v2/candidates/digital-marketplace', 'digital-marketplace'))
	router.get('/v2/candidates/digital-marketplace/suppliers/supply', (req, res) => renderPage(req, res, 'v2/candidates/digital-marketplace/supply', 'digital-marketplace-supply'))

	router.get('/v2/candidates/digital-marketplace/launch', (req, res) => {
		getData(req).digitalMarketplaceSignedIn = true
		res.redirect('/v2/candidates/digital-marketplace')
	})

	router.get('/v2/candidates/digital-marketplace/sign-out', (req, res) => {
		delete getData(req).digitalMarketplaceSignedIn
		res.redirect('/v2/candidates/digital-marketplace')
	})

	router.get([
		'/v2/candidates/digital-marketplace/login',
		'/v2/candidates/digital-marketplace/suppliers/create/start'
	], (req, res) => {
		const data = getData(req)
		data.entryPoint = 'candidate'
		data.candidateServiceName = 'Digital Marketplace'
		data.candidateServicePath = '/v2/candidates/digital-marketplace'
		data.previousPage = 'home'
		res.redirect('/v2/registration/sign-up-start')
	})

	router.get('/v2/candidates/kahootz/launch', (req, res) => {
		getData(req).kahootzSignedIn = true
		res.redirect('/v2/candidates/kahootz')
	})

	router.get('/v2/candidates/kahootz/sign-out', (req, res) => {
		delete getData(req).kahootzSignedIn
		res.redirect('/v2/candidates/kahootz')
	})

	router.get(['/v2/candidates/kahootz/login', '/v2/candidates/kahootz/register'], (req, res) => {
		const data = getData(req)
		data.entryPoint = 'candidate'
		data.candidateServiceName = 'Kahootz'
		data.candidateServicePath = '/v2/candidates/kahootz'
		data.previousPage = 'home'
		res.redirect('/v2/registration/sign-up-start')
	})

	router.get('/v2/candidates/gca', (req, res) => renderPage(req, res, 'v2/candidates/gca', 'gca'))

	router.get(['/v2/candidates/gca/start', '/v2/candidates/gca/login', '/v2/candidates/gca/register'], (req, res) => {
		const data = getData(req)
		data.entryPoint = 'candidate'
		data.candidateServiceName = 'GCA'
		data.candidateServicePath = '/v2/candidates/gca'
		data.previousPage = 'home'
		if (data.loginMethod === 'auth0' && req.path !== '/v2/candidates/gca/start') {
			resetRegistration(data)
			const isLogin = req.path === '/v2/candidates/gca/login'
			data.accountAction = isLogin ? 'sign-in' : 'create-account'
			data.previousPage = 'home'
			return res.redirect(`/v2/registration/auth0/${isLogin ? 'sign-in' : 'create-email'}`)
		}
		res.redirect('/v2/registration/sign-up-start')
	})

	router.get('/v2/candidates/gca/sign-out', (req, res) => {
		delete getData(req).gcaSignedIn
		res.redirect('/v2/candidates/gca')
	})

	router.get([
		'/v2/candidates/fleet-portal/login',
		'/v2/candidates/fleet-portal/register',
		'/v2/registration/candidate-start'
	], (req, res) => {
		const data = getData(req)
		data.entryPoint = 'candidate'
		data.candidateServiceName = 'Fleet Portal'
		data.candidateServicePath = '/v2/candidates/fleet-portal'
		data.previousPage = 'home'
		res.redirect('/v2/registration/sign-up-start')
	})

	router.get('/v2/registration/one-login/sign-up-start', (req, res) => {
		if (getData(req).loginMethod === 'auth0') return res.redirect('/v2/registration/auth0/sign-up-start')
		renderPage(req, res, 'v2/registration/one-login/sign-up-start', 'sign-up-start')
	})
	router.post('/v2/registration/one-login/sign-up-start', (req, res) => {
		const data = getData(req)
		const accountAction = (req.body || {}).accountAction
		resetRegistration(data)
		data.accountAction = accountAction
		redirectAfterPost(req, res, 'sign-up-start', accountAction === 'sign-in' ? 'login-email' : 'create-email', true)
	})

	router.get('/v2/registration/auth0/:page', (req, res, next) => {
		const pages = ['sign-up-start', 'create-email', 'verify-email', 'create-password',
			'select-2fa', 'phone-number', 'phone-code', 'authenticator-app',
			'disable-2fa', 'account-created', 'sign-in', 'login-password', 'login-phone-code', 'login-app-code',
			'forgot-password', 'reset-password-check-email', 'reset-password-check-phone', 'reset-password', 'password-reset-success']
		if (!pages.includes(req.params.page)) return next()
		if (req.params.page === 'forgot-password') {
			const data = getData(req)
			data.resetEmail = data.email
			data.resetPasswordSource = 'login-password'
			return res.redirect('/v2/registration/auth0/reset-password-check-email')
		}
		if (req.params.page === 'account-created' && hasExistingOrganisations(getData(req))) {
			return res.redirect('/v2/registration/select-your-organisation')
		}
		renderPage(req, res, `v2/registration/auth0/${req.params.page}`, req.params.page)
	})
	router.post('/v2/registration/auth0/sign-up-start', (req, res) => {
		const data = getData(req)
		const action = (req.body || {}).accountAction
		resetRegistration(data)
		data.accountAction = action
		res.redirect(`/v2/registration/auth0/${action === 'sign-in' ? 'sign-in' : 'create-email'}`)
	})
	router.post('/v2/registration/auth0/create-email', (req, res) => {
		const data = getData(req)
		data.email = text((req.body || {}).email)
		if (!data.email) {
			return renderValidationErrors(req, res, 'auth0/create-email', { email: 'Enter your email address' })
		}
		if (data.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
			return renderValidationErrors(req, res, 'auth0/create-email', { email: 'Enter an email address in the correct format, like name@example.com' })
		}
		res.redirect(`/v2/registration/auth0/${hasExistingOrganisations(data) ? 'login-password' : 'verify-email'}`)
	})
	router.post('/v2/registration/auth0/login-password', (req, res) => {
		getData(req).previousPage = 'login-password'
		res.redirect('/v2/registration/auth0/login-phone-code')
	})
	router.post('/v2/registration/auth0/forgot-password', (req, res) => {
		const data = getData(req)
		data.email = text((req.body || {}).email)
		if (!data.email) {
			return renderValidationErrors(req, res, 'auth0/sign-in', { email: 'Enter your email address' })
		}
		if (data.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
			return renderValidationErrors(req, res, 'auth0/sign-in', { email: 'Enter an email address in the correct format, like name@example.com' })
		}
		data.resetEmail = data.email
		data.resetPasswordSource = 'sign-in'
		res.redirect('/v2/registration/auth0/reset-password-check-email')
	})
	router.post('/v2/registration/auth0/reset-password-check-email', (req, res) => {
		res.redirect('/v2/registration/auth0/reset-password-check-phone')
	})
	router.post('/v2/registration/auth0/reset-password-check-phone', (req, res) => {
		res.redirect('/v2/registration/auth0/reset-password')
	})
	router.post('/v2/registration/auth0/reset-password', (req, res) => {
		redirectAfterPost(req, res, 'reset-password', 'enter-your-name')
	})
	router.post('/v2/registration/auth0/verify-email', (req, res) => {
		res.redirect('/v2/registration/auth0/create-password')
	})
	router.post('/v2/registration/auth0/create-password', (req, res) => {
		res.redirect('/v2/registration/auth0/select-2fa')
	})
	router.post('/v2/registration/auth0/select-2fa', (req, res) => {
		const data = getData(req)
		data.auth0Mfa = text((req.body || {}).auth0Mfa)
		if (!['text', 'app', 'none'].includes(data.auth0Mfa)) {
			return renderValidationErrors(req, res, 'auth0/select-2fa', {
				auth0Mfa: 'Select how you want to get security codes, or select none'
			})
		}
		const nextPage = data.auth0Mfa === 'text' ? 'phone-number' : data.auth0Mfa === 'app' ? 'authenticator-app' : 'disable-2fa'
		res.redirect(`/v2/registration/auth0/${nextPage}`)
	})
	router.post('/v2/registration/auth0/phone-number', (req, res) => {
		const data = getData(req)
		data.phoneNumber = text((req.body || {}).phoneNumber)
		if (!data.phoneNumber) {
			return renderValidationErrors(req, res, 'auth0/phone-number', { phoneNumber: 'Enter your mobile phone number' })
		}
		const phoneDigits = data.phoneNumber.replace(/[\s().-]/g, '')
		if (!/^\+?\d{7,15}$/.test(phoneDigits)) {
			return renderValidationErrors(req, res, 'auth0/phone-number', { phoneNumber: 'Enter a mobile phone number in the correct format' })
		}
		res.redirect('/v2/registration/auth0/phone-code')
	})
	router.post('/v2/registration/auth0/phone-code', (req, res) => {
		res.redirect('/v2/registration/auth0/account-created')
	})
	router.post('/v2/registration/auth0/authenticator-app', (req, res) => {
		res.redirect('/v2/registration/auth0/account-created')
	})
	router.post('/v2/registration/auth0/disable-2fa', (req, res) => {
		const data = getData(req)
		data.disable2fa = text((req.body || {}).disable2fa)
		if (!['yes', 'no'].includes(data.disable2fa)) {
			return renderValidationErrors(req, res, 'auth0/disable-2fa', {
				disable2fa: 'Select yes if you want to continue without two-factor authentication'
			})
		}
		res.redirect(`/v2/registration/auth0/${data.disable2fa === 'yes' ? 'account-created' : 'select-2fa'}`)
	})
	router.post('/v2/registration/auth0/account-created', (req, res) => {
		redirectAfterPost(req, res, 'account-created', 'enter-your-name')
	})
	router.post('/v2/registration/auth0/sign-in', (req, res) => {
		const data = getData(req)
		data.email = text((req.body || {}).email)
		const errors = {}
		if (!data.email) {
			errors.email = 'Enter your email address'
		} else if (data.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
			errors.email = 'Enter an email address in the correct format, like name@example.com'
		}
		if (Object.keys(errors).length) {
			return renderValidationErrors(req, res, 'auth0/sign-in', errors)
		}
		data.previousPage = 'sign-in'
		res.redirect('/v2/registration/auth0/login-phone-code')
	})
	router.post('/v2/registration/auth0/login-phone-code', (req, res) => {
		redirectAfterPost(req, res, 'login-phone-code', 'enter-your-name')
	})
	router.post('/v2/registration/auth0/login-app-code', (req, res) => {
		redirectAfterPost(req, res, 'login-app-code', 'enter-your-name')
	})

	router.get('/v2/registration/one-login/create-email', (req, res) => renderPage(req, res, 'v2/registration/one-login/create-email', 'create-email'))
	router.post('/v2/registration/one-login/create-email', (req, res) => {
		getData(req).email = (req.body || {}).email
		redirectAfterPost(req, res, 'create-email', 'verify-email', true)
	})

	router.get('/v2/registration/one-login/verify-email', (req, res) => renderPage(req, res, 'v2/registration/one-login/verify-email', 'verify-email'))
	router.post('/v2/registration/one-login/verify-email', (req, res) => {
		delete getData(req).emailCode
		redirectAfterPost(req, res, 'verify-email', 'create-password', true)
	})

	router.get('/v2/registration/one-login/create-password', (req, res) => renderPage(req, res, 'v2/registration/one-login/create-password', 'create-password'))
	router.post('/v2/registration/one-login/create-password', (req, res) => {
		const data = getData(req)
		delete data.password
		delete data['confirm-password']
		redirectAfterPost(req, res, 'create-password', 'get-security-codes', true)
	})

	router.get('/v2/registration/one-login/get-security-codes', (req, res) => renderPage(req, res, 'v2/registration/one-login/get-security-codes', 'get-security-codes'))
	router.post('/v2/registration/one-login/get-security-codes', (req, res) => {
		getData(req).mfaOptions = (req.body || {}).mfaOptions
		redirectAfterPost(req, res, 'get-security-codes', getData(req).mfaOptions === 'AUTH_APP' ? 'authenticator-app' : 'mobile-phone', true)
	})

	router.get('/v2/registration/one-login/mobile-phone', (req, res) => renderPage(req, res, 'v2/registration/one-login/mobile-phone', 'mobile-phone'))
	router.post('/v2/registration/one-login/mobile-phone', (req, res) => {
		getData(req).phoneNumber = (req.body || {}).phoneNumber
		redirectAfterPost(req, res, 'mobile-phone', 'check-your-phone', true)
	})

	router.get('/v2/registration/one-login/check-your-phone', (req, res) => renderPage(req, res, 'v2/registration/one-login/check-your-phone', 'check-your-phone'))
	router.post('/v2/registration/one-login/check-your-phone', (req, res) => {
		delete getData(req).code
		const isLogin = getData(req).previousPage === 'login-password'
		redirectAfterPost(req, res, 'check-your-phone', isLogin ? 'continue-service' : 'account-created', !isLogin)
	})

	router.get('/v2/registration/one-login/authenticator-app', (req, res) => renderPage(req, res, 'v2/registration/one-login/authenticator-app', 'authenticator-app'))
	router.post('/v2/registration/one-login/authenticator-app', (req, res) => {
		delete getData(req).authenticatorCode
		redirectAfterPost(req, res, 'authenticator-app', 'account-created', true)
	})

	router.get('/v2/registration/one-login/account-created', (req, res) => {
		if (hasExistingOrganisations(getData(req))) return res.redirect('/v2/registration/select-your-organisation')
		renderPage(req, res, 'v2/registration/one-login/account-created', 'account-created')
	})
	router.post('/v2/registration/one-login/account-created', (req, res) => redirectAfterPost(req, res, 'account-created', 'enter-your-name'))

	router.get('/v2/registration/one-login/login-email', (req, res) => renderPage(req, res, 'v2/registration/one-login/login-email', 'login-email'))
	router.post('/v2/registration/one-login/login-email', (req, res) => {
		getData(req).email = (req.body || {}).email
		redirectAfterPost(req, res, 'login-email', 'login-password', true)
	})

	router.get('/v2/registration/one-login/login-password', (req, res) => renderPage(req, res, 'v2/registration/one-login/login-password', 'login-password'))
	router.post('/v2/registration/one-login/login-password', (req, res) => {
		delete getData(req).loginPassword
		redirectAfterPost(req, res, 'login-password', 'login-check-your-phone', true)
	})

	router.get('/v2/registration/one-login/login-check-your-phone', (req, res) => renderPage(req, res, 'v2/registration/one-login/login-check-your-phone', 'login-check-your-phone'))
	router.post('/v2/registration/one-login/login-check-your-phone', (req, res) => {
		delete getData(req).code
		redirectAfterPost(req, res, 'login-check-your-phone', 'signed-in', true)
	})

	router.get('/v2/registration/one-login/signed-in', (req, res) => renderPage(req, res, 'v2/registration/one-login/signed-in', 'signed-in'))
	router.post('/v2/registration/one-login/signed-in', (req, res) => {
		if (getData(req).passwordResetComplete) {
			return redirectAfterPost(req, res, 'reset-password', 'select-your-organisation')
		}
		redirectAfterPost(req, res, 'signed-in', 'enter-your-name')
	})

	router.get('/v2/registration/one-login/reset-password-check-email', (req, res) => renderPage(req, res, 'v2/registration/one-login/reset-password-check-email', 'reset-password-check-email'))
	router.post('/v2/registration/one-login/reset-password-check-email', (req, res) => {
		redirectAfterPost(req, res, 'reset-password-check-email', 'reset-password-check-phone', true)
	})
	router.get('/v2/registration/one-login/reset-password-check-phone', (req, res) => renderPage(req, res, 'v2/registration/one-login/reset-password-check-phone', 'reset-password-check-phone'))
	router.post('/v2/registration/one-login/reset-password-check-phone', (req, res) => {
		redirectAfterPost(req, res, 'reset-password-check-phone', 'reset-password', true)
	})
	router.get('/v2/registration/one-login/reset-password', (req, res) => renderPage(req, res, 'v2/registration/one-login/reset-password', 'reset-password'))
	router.post('/v2/registration/one-login/reset-password', (req, res) => {
		getData(req).passwordResetComplete = true
		res.redirect('/v2/registration/one-login/signed-in')
	})

	router.get('/v2/registration/one-login/login-second-factor', (req, res) => renderPage(req, res, 'v2/registration/one-login/login-second-factor', 'login-second-factor'))
	router.post('/v2/registration/one-login/login-second-factor', (req, res) => {
		const data = getData(req)
		data.loginTwoFactorMethod = (req.body || {}).loginTwoFactorMethod
		redirectAfterPost(req, res, 'login-second-factor', data.loginTwoFactorMethod === 'authenticator' ? 'authenticator-code' : 'check-phone', true)
	})

	router.get('/v2/registration/one-login/check-phone', (req, res) => renderPage(req, res, 'v2/registration/one-login/check-phone', 'check-phone'))
	router.post('/v2/registration/one-login/check-phone', (req, res) => {
		delete getData(req).loginTextCode
		redirectAfterPost(req, res, 'check-phone', 'signed-in', true)
	})

	router.get('/v2/registration/one-login/authenticator-code', (req, res) => renderPage(req, res, 'v2/registration/one-login/authenticator-code', 'authenticator-code'))
	router.post('/v2/registration/one-login/authenticator-code', (req, res) => {
		delete getData(req).loginAuthenticatorCode
		redirectAfterPost(req, res, 'authenticator-code', 'signed-in', true)
	})

	router.get('/v2/registration/continue-service', (req, res) => res.redirect('/v2/registration/enter-your-name'))
	router.post('/v2/registration/continue-service', (req, res) => redirectAfterPost(req, res, 'continue-service', 'enter-your-name'))

	router.get('/v2/registration/select-your-organisation', (req, res) => {
		const data = getData(req)
		if (!hasExistingOrganisations(data) && !data.organisationId && !data.registerAdditionalOrganisation && !data.passwordResetComplete) return res.redirect('/v2/registration/enter-your-name')
		renderPage(req, res, 'v2/registration/select-your-organisation', 'select-your-organisation')
	})
	router.post('/v2/registration/select-your-organisation', (req, res) => {
		const data = getData(req)
		if (!hasExistingOrganisations(data) && !data.organisationId && !data.registerAdditionalOrganisation && !data.passwordResetComplete) return res.redirect('/v2/registration/enter-your-name')
		const organisation = text((req.body || {})._selectedOrganisation)
		if (!organisation || (organisation === 'current-organisation' && !data.organisationId)) {
			return renderPage(req, res, 'v2/registration/select-your-organisation', 'select-your-organisation', {
				errors: { selectedOrganisation: { text: 'Select an organisation' } },
				errorList: [{ text: 'Select an organisation', href: '#selectedOrganisation' }]
			})
		}
		const email = data.email
		if (organisation === 'new') {
			const fullName = getFullName(data) || 'Test User'
			resetRegistration(data)
			Object.assign(data, { email, fullName, registerAdditionalOrganisation: true })
			return res.redirect('/v2/registration/register-your-organisation')
		}
		if (organisation !== 'current-organisation') {
			resetRegistration(data)
			Object.assign(data, {
				email, fullName: 'Test User',
				organisationName: organisation,
				organisationActivities: 'buyer',
				organisationId: 'ORG-10000001',
				organisationDetailsRoute: 'manual',
				organisationAddressRoute: 'manual-uk',
				addressLine1: '123 Example Street', addressTown: 'London', addressPostcode: 'SW1A 1AA',
				isOrganisationAdmin: 'yes', selectedOrganisation: organisation
			})
		}
		if (data.entryPoint === 'candidate' && data.candidateServiceName === 'GCA') data.gcaSignedIn = true
		if (data.entryPoint === 'candidate' && data.candidateServiceName === 'Fleet Portal') data.fleetPortalSignedIn = true
		if (data.entryPoint === 'candidate' && data.candidateServiceName === 'Kahootz') data.kahootzSignedIn = true
		if (data.entryPoint === 'candidate' && data.candidateServiceName === 'Digital Marketplace') data.digitalMarketplaceSignedIn = true
		if (data.entryPoint === 'candidate' && data.candidateServiceName === 'Digital Foundation') data.digitalFoundationSignedIn = true
		if (data.entryPoint === 'candidate' && data.candidateServiceName === 'RMI') data.rmiSignedIn = true
		if (data.entryPoint === 'candidate' && data.candidateServicePath) {
			return res.redirect(data.candidateServicePath)
		}
		res.redirect('/v2/organisation-home')
	})

	router.get('/v2/registration/enter-your-name', (req, res) => {
		if (hasExistingOrganisations(getData(req))) return res.redirect('/v2/registration/select-your-organisation')
		renderPage(req, res, 'v2/registration/enter-your-name', 'enter-your-name')
	})
	router.post('/v2/registration/enter-your-name', (req, res) => {
		const data = getData(req)
		if (hasExistingOrganisations(data)) return res.redirect('/v2/registration/select-your-organisation')
		data.fullName = text((req.body || {}).fullName)
		delete data.firstName
		delete data.lastName
		const errors = {}
		if (!data.fullName) errors.fullName = 'Enter your full name'
		if (Object.keys(errors).length) {
			return renderValidationErrors(req, res, 'enter-your-name', errors)
		}
		if (req.query.from === 'check-answers') {
			return res.redirect('/v2/registration/check-answers')
		}
		redirectAfterPost(req, res, 'enter-your-name', 'user-account-created')
	})

	router.get('/v2/registration/user-account-created', (req, res) => {
		if (hasExistingOrganisations(getData(req))) return res.redirect('/v2/registration/select-your-organisation')
		renderPage(req, res, 'v2/registration/user-account-created', 'user-account-created')
	})
	router.post('/v2/registration/user-account-created', (req, res) => {
		if (hasExistingOrganisations(getData(req))) return res.redirect('/v2/registration/select-your-organisation')
		redirectAfterPost(req, res, 'user-account-created', 'register-your-organisation')
	})

	router.get('/v2/registration/organisation-select', (req, res) => renderPage(req, res, 'v2/registration/organisation-select', 'organisation-select'))
	router.get('/v2/registration/org-account-already-exists', (req, res) => {
		const data = getData(req)
		if (data.matchingOrganisationName !== 'Test Limited') {
			return res.redirect('/v2/registration/register-your-organisation')
		}
		renderPage(req, res, 'v2/registration/org-account-already-exists', 'org-account-already-exists')
	})
	router.post('/v2/registration/org-account-already-exists', (req, res) => {
		const data = getData(req)
		data.requestToJoin = text((req.body || {}).requestToJoin)
		data.shareDetailsConsent = selections((req.body || {}).shareDetailsConsent).filter(value => value === 'yes')
		const errors = {}
		if (!['yes', 'no'].includes(data.requestToJoin)) {
			errors.requestToJoin = 'Select yes if you want to request to join this organisation'
		}
		if (data.requestToJoin === 'yes' && !data.shareDetailsConsent.includes('yes')) {
			errors.shareDetailsConsent = 'Confirm that you understand your name and email address will be shared with the administrator for this organisation'
		}
		if (Object.keys(errors).length) {
			return renderValidationErrors(req, res, 'org-account-already-exists', errors)
		}
		redirectAfterPost(req, res, 'org-account-already-exists', data.requestToJoin === 'yes' ? 'request-access-sent' : 'cannot-continue')
	})
	router.get('/v2/registration/request-access-sent', (req, res) => renderPage(req, res, 'v2/registration/request-access-sent', 'request-access-sent'))
	router.post('/v2/registration/organisation-select', (req, res) => {
		const data = getData(req)
		data.organisationChoice = text((req.body || {}).organisationChoice)
		if (!['new', 'existing'].includes(data.organisationChoice)) {
			return renderValidationErrors(req, res, 'organisation-select', {
				organisationChoice: 'Select an organisation to register or request to join'
			}, { organisationChoice: 'organisationToRegister' })
		}
		if (data.organisationChoice !== 'existing') {
			delete data.matchingOrganisationName
			delete data.matchingOrganisationSource
		}
		redirectAfterPost(req, res, 'organisation-select', data.organisationChoice === 'existing' ? 'join-organisation' : 'register-your-organisation')
	})

	router.get('/v2/registration/register-your-organisation', (req, res) => renderPage(req, res, 'v2/registration/register-your-organisation', 'register-your-organisation'))
	router.post('/v2/registration/register-your-organisation', (req, res) => redirectAfterPost(req, res, 'register-your-organisation', 'organisation-activities'))

	router.get('/v2/registration/companies-house-check', (req, res) => {
		if (getData(req).organisationActivities === 'buyer') {
			return res.redirect('/v2/registration/registry-check')
		}
		renderPage(req, res, 'v2/registration/companies-house-check', 'companies-house-check')
	})
	router.post('/v2/registration/companies-house-check', async (req, res) => {
		const data = getData(req)
		if (data.organisationActivities === 'buyer') {
			return res.redirect('/v2/registration/registry-check')
		}
		const body = req.body || {}
		data.hasCompaniesHouseNumber = text(body.hasCompaniesHouseNumber)
		data.companiesHouseNumber = text(body.companiesHouseNumber)
		const errors = {}
		if (!['yes', 'no'].includes(data.hasCompaniesHouseNumber)) {
			errors.hasCompaniesHouseNumber = 'Select yes if your organisation has a Companies House number'
		}
		if (data.hasCompaniesHouseNumber === 'yes') {
			if (!data.companiesHouseNumber) {
				errors.companiesHouseNumber = 'Enter your Companies House number'
			} else if (!/^[A-Z\d]{8}$/i.test(data.companiesHouseNumber.replace(/\s+/g, ''))) {
				errors.companiesHouseNumber = 'Enter a Companies House number using 8 letters or numbers'
			}
		}
		if (Object.keys(errors).length) {
			return renderValidationErrors(req, res, 'companies-house-check', errors)
		}
		data.companiesHouseNumber = data.hasCompaniesHouseNumber === 'yes' && typeof body.companiesHouseNumber === 'string'
			? body.companiesHouseNumber.trim().replace(/\s+/g, '').toUpperCase()
			: undefined
		delete data.companiesHouseDetails
		delete data.organisationIsCorrect
		delete data.organisationDetailsRoute
		delete data.matchingOrganisationName
		delete data.matchingOrganisationSource
		delete data.matchingOrganisationSource
		delete data.organisationAddressRoute
		delete data.hasCompletedRegistryCheck
		delete data.selectedRegistry
		delete data.registryNumber
		delete data.organisationName
		delete data.organisationPostcode
		delete data.organisationAddresses
		delete data.selectedOrganisationAddress
		delete data.addressLine1
		delete data.addressLine2
		delete data.addressTown
		delete data.addressPostcode
		delete data.internationalAddressLine1
		delete data.internationalAddressLine2
		delete data.internationalTown
		delete data.internationalPostcode
		delete data.internationalCountry

		if (data.hasCompaniesHouseNumber === 'yes') {
			try {
				data.companiesHouseDetails = await findCompanyByNumber(data.companiesHouseNumber)
				if (!data.companiesHouseDetails) {
					return renderValidationErrors(req, res, 'companies-house-check', {
						companiesHouseNumber: 'No company found with this Companies House number. Check the number and try again'
					})
				}
				data.organisationDetailsRoute = 'companies-house'
				if (data.companiesHouseNumber === '04301762' ||
					data.companiesHouseDetails.name.trim().toLowerCase() === 'test limited') {
					data.matchingOrganisationName = 'Test Limited'
					data.matchingOrganisationSource = 'companies-house'
				}
			} catch (error) {
				console.error('Companies House lookup failed:', error.code || error.message)
				const message = error.code === 'COMPANIES_HOUSE_HTTP_429'
					? 'The Companies House service is busy. Try again later.'
					: 'We could not retrieve company details just now. Try again later.'
				return renderPage(req, res, 'v2/registration/companies-house-check', 'companies-house-check', {
					serviceError: message
				})
			}
		} else {
			data.organisationDetailsRoute = 'manual'
		}

		const nextPage = data.hasCompaniesHouseNumber === 'yes' ? 'organisation-correct' : 'registry-check'
		redirectAfterPost(req, res, 'companies-house-check', nextPage)
	})

	router.get('/v2/registration/registry-check', (req, res) => renderPage(req, res, 'v2/registration/registry-check', 'registry-check'))
	router.post('/v2/registration/registry-check', (req, res) => {
		const data = getData(req)
		data.selectedRegistry = text((req.body || {}).selectedRegistry)
		const registries = [
			'Charity Commission (England and Wales)', 'Scottish Charity Register',
			'Charity Commission for Northern Ireland', 'Mutuals Public Register', 'Guernsey Registry',
			'Jersey Financial Services Commission Registry', 'Isle of Man Companies Registry',
			'NHS Organisation Data Service', 'UK Register of Learning Providers (UKPRN number)', 'no'
		]
		if (!registries.includes(data.selectedRegistry)) {
			return renderValidationErrors(req, res, 'registry-check', {
				selectedRegistry: 'Select a registry your organisation is on, or select none of these'
			}, { selectedRegistry: 'hasOtherRegistry' })
		}
		data.hasCompletedRegistryCheck = true
		if (data.organisationDetailsRoute !== 'companies-house') {
			data.organisationDetailsRoute = 'manual'
		}
		redirectAfterPost(req, res, 'registry-check', data.selectedRegistry !== 'no' ? 'registry-number' : 'organisation-name')
	})

	router.get('/v2/registration/registry-number', (req, res) => renderPage(req, res, 'v2/registration/registry-number', 'registry-number'))
	router.post('/v2/registration/registry-number', (req, res) => {
		const data = getData(req)
		data.registryNumber = text((req.body || {}).registryNumber)
		if (!data.registryNumber) {
			const registryName = data.selectedRegistry && data.selectedRegistry !== 'no' ? data.selectedRegistry : 'registry'
			return renderValidationErrors(req, res, 'registry-number', {
				registryNumber: `Enter your organisation's ${registryName} number`
			})
		}
		redirectAfterPost(req, res, 'registry-number', 'organisation-name')
	})

	router.get('/v2/registration/organisation-correct', (req, res) => {
		const data = getData(req)
		if (data.hasCompaniesHouseNumber !== 'yes' || !data.companiesHouseDetails) {
			return res.redirect('/v2/registration/companies-house-check')
		}
		renderPage(req, res, 'v2/registration/organisation-correct', 'organisation-correct')
	})
	router.post('/v2/registration/organisation-correct', (req, res) => {
		const data = getData(req)
		if (data.hasCompaniesHouseNumber !== 'yes' || !data.companiesHouseDetails) {
			return res.redirect('/v2/registration/companies-house-check')
		}
		data.organisationIsCorrect = text((req.body || {}).organisationIsCorrect)
		if (!['yes', 'no'].includes(data.organisationIsCorrect)) {
			return renderValidationErrors(req, res, 'organisation-correct', {
				organisationIsCorrect: 'Select yes if these organisation details are correct'
			}, { organisationIsCorrect: 'organisationIsCorrect-yes' })
		}
		if (data.organisationIsCorrect !== 'yes') {
			delete data.organisationDetailsRoute
			delete data.hasCompletedRegistryCheck
		}
		const nextPage = data.organisationIsCorrect !== 'yes'
			? 'companies-house-check'
			: data.matchingOrganisationSource === 'companies-house'
				? 'org-account-already-exists'
				: 'organisation-admin'
		redirectAfterPost(req, res, 'organisation-correct', nextPage)
	})

	router.get('/v2/registration/organisation-name', (req, res) => renderPage(req, res, 'v2/registration/organisation-name', 'organisation-name'))
	router.post('/v2/registration/organisation-name', (req, res) => {
		const data = getData(req)
		data.organisationName = typeof (req.body || {}).organisationName === 'string'
			? req.body.organisationName.trim()
			: ''
		if (!data.organisationName) {
			return renderValidationErrors(req, res, 'organisation-name', {
				organisationName: "Enter your organisation's name"
			})
		}
		if (!isOrganisationEdit(req) && data.organisationName.toLowerCase() === 'test limited') {
			data.matchingOrganisationName = 'Test Limited'
			data.matchingOrganisationSource = 'organisation-name'
			return redirectAfterPost(req, res, 'organisation-name', 'org-account-already-exists')
		}
		delete data.matchingOrganisationName
		delete data.matchingOrganisationSource
		redirectAfterPost(req, res, 'organisation-name', 'organisation-postcode')
	})

	router.get('/v2/registration/organisation-postcode', (req, res) => renderPage(req, res, 'v2/registration/organisation-postcode', 'organisation-postcode'))
	router.post('/v2/registration/organisation-postcode', async (req, res) => {
		const data = getData(req)
		const submittedPostcode = (req.body || {}).organisationPostcode
		data.organisationPostcode = typeof submittedPostcode === 'string' ? submittedPostcode.trim() : ''
		if (!data.organisationPostcode) {
			return renderValidationErrors(req, res, 'organisation-postcode', {
				organisationPostcode: 'Enter a postcode'
			})
		}
		if (!isUKPostcode(data.organisationPostcode)) {
			return renderValidationErrors(req, res, 'organisation-postcode', {
				organisationPostcode: 'Enter a full UK postcode'
			})
		}
		data.organisationAddresses = []
		data.selectedOrganisationAddress = undefined

		try {
			const addresses = await findAddressesByPostcode(data.organisationPostcode)
			data.organisationAddresses = addresses.map(address => ({ text: address, value: address }))
			data.selectedOrganisationAddress = undefined
		} catch (error) {
			console.error('OS Places postcode lookup failed:', error.code || error.message)
			const message = error.code === 'MISSING_OS_PLACES_CREDENTIALS'
				? 'Address lookup is not available. Enter your organisation’s address manually.'
				: 'We could not look up that postcode just now. Try again.'
			return renderPage(req, res, 'v2/registration/organisation-postcode', 'organisation-postcode', {
				serviceError: message,
				showManualAddressLink: true
			})
		}
		redirectAfterPost(req, res, 'organisation-postcode', 'organisation-address-select')
	})

	router.get('/v2/registration/organisation-address-select', (req, res) => renderPage(req, res, 'v2/registration/organisation-address-select', 'organisation-address-select'))
	router.post('/v2/registration/organisation-address-select', (req, res) => {
		const data = getData(req)
		const selectedAddress = text((req.body || {}).selectedOrganisationAddress)
		data.selectedOrganisationAddress = selectedAddress
		const isAddressFromLookup = Array.isArray(data.organisationAddresses) &&
			data.organisationAddresses.some(address => address.value === selectedAddress)
		if (!isAddressFromLookup) {
			return renderValidationErrors(req, res, 'organisation-address-select', {
				selectedOrganisationAddress: "Select your organisation's address"
			})
		}
		delete data.addressLine1
		delete data.addressLine2
		delete data.addressTown
		delete data.addressPostcode
		delete data.internationalAddressLine1
		delete data.internationalAddressLine2
		delete data.internationalTown
		delete data.internationalPostcode
		delete data.internationalCountry
		data.selectedOrganisationAddress = selectedAddress
		data.organisationAddressRoute = selectedAddress === 'manual' ? undefined : 'os-places'
		redirectAfterPost(req, res, 'organisation-address-select', data.selectedOrganisationAddress === 'manual' ? 'organisation-address' : 'organisation-admin')
	})

	router.get('/v2/registration/organisation-address', (req, res) => renderPage(req, res, 'v2/registration/organisation-address', 'organisation-address'))
	router.post('/v2/registration/organisation-address', (req, res) => {
		const data = getData(req)
		data.addressLine1 = text((req.body || {}).addressLine1)
		data.addressLine2 = text((req.body || {}).addressLine2)
		data.addressTown = text((req.body || {}).addressTown)
		data.addressPostcode = text((req.body || {}).addressPostcode)
		const errors = {}
		if (!data.addressLine1) errors.addressLine1 = 'Enter address line 1, typically the building and street'
		if (!data.addressTown) errors.addressTown = 'Enter a town or city'
		if (!data.addressPostcode) errors.addressPostcode = 'Enter a postcode'
		else if (!isUKPostcode(data.addressPostcode)) errors.addressPostcode = 'Enter a full UK postcode'
		if (Object.keys(errors).length) {
			return renderValidationErrors(req, res, 'organisation-address', errors)
		}
		data.organisationAddressRoute = 'manual-uk'
		delete data.internationalAddressLine1
		delete data.internationalAddressLine2
		delete data.internationalTown
		delete data.internationalPostcode
		delete data.internationalCountry
		delete data.selectedOrganisationAddress
		if (!isOrganisationEdit(req) && typeof data.organisationName === 'string' &&
			data.organisationName.trim().toLowerCase() === 'test limited') {
			data.matchingOrganisationName = 'Test Limited'
			data.matchingOrganisationSource = 'manual-address'
			return redirectAfterPost(req, res, 'organisation-address', 'org-account-already-exists')
		}
		redirectAfterPost(req, res, 'organisation-address', 'organisation-admin')
	})

	router.get('/v2/registration/international-organisation-address', (req, res) => renderPage(req, res, 'v2/registration/international-organisation-address', 'international-organisation-address'))
	router.post('/v2/registration/international-organisation-address', (req, res) => {
		const data = getData(req)
		data.internationalAddressLine1 = text((req.body || {}).internationalAddressLine1)
		data.internationalAddressLine2 = text((req.body || {}).internationalAddressLine2)
		data.internationalTown = text((req.body || {}).internationalTown)
		data.internationalPostcode = text((req.body || {}).internationalPostcode)
		data.internationalCountry = text((req.body || {}).internationalCountry)
		const errors = {}
		if (!data.internationalAddressLine1) errors.internationalAddressLine1 = 'Enter address line 1, typically the building and street'
		if (!data.internationalTown) errors.internationalTown = 'Enter a town or city'
		if (!countries.some(country => country.value === data.internationalCountry)) {
			errors.internationalCountry = 'Select a country'
		}
		if (Object.keys(errors).length) {
			return renderValidationErrors(req, res, 'international-organisation-address', errors)
		}
		data.organisationAddressRoute = 'manual-international'
		delete data.addressLine1
		delete data.addressLine2
		delete data.addressTown
		delete data.addressPostcode
		delete data.selectedOrganisationAddress
		if (!isOrganisationEdit(req) && typeof data.organisationName === 'string' &&
			data.organisationName.trim().toLowerCase() === 'test limited') {
			data.matchingOrganisationName = 'Test Limited'
			data.matchingOrganisationSource = 'manual-address'
			return redirectAfterPost(req, res, 'international-organisation-address', 'org-account-already-exists')
		}
		redirectAfterPost(req, res, 'international-organisation-address', 'organisation-admin')
	})

	router.get('/v2/registration/organisation-admin', (req, res) => renderPage(req, res, 'v2/registration/organisation-admin', 'organisation-admin'))
	router.post('/v2/registration/organisation-admin', (req, res) => {
		const data = getData(req)
		data.isOrganisationAdmin = text((req.body || {}).isOrganisationAdmin)
		if (!['yes', 'no'].includes(data.isOrganisationAdmin)) {
			return renderValidationErrors(req, res, 'organisation-admin', {
				isOrganisationAdmin: 'Select yes if you want to be the administrator for your organisation'
			}, { isOrganisationAdmin: 'isOrganisationAdmin-yes' })
		}
		const nextPage = data.organisationActivities === 'buyer' ? 'organisation-type' : 'organisation-description'
		redirectAfterPost(req, res, 'organisation-admin', data.isOrganisationAdmin === 'yes' ? nextPage : 'cannot-continue')
	})

	router.get('/v2/registration/join-organisation', (req, res) => renderPage(req, res, 'v2/registration/join-organisation', 'join-organisation'))
	router.post('/v2/registration/join-organisation', (req, res) => {
		const data = getData(req)
		data.joinOrganisation = text((req.body || {}).joinOrganisation)
		data.shareDetailsConsent = selections((req.body || {}).shareDetailsConsent).filter(value => value === 'yes')
		const errors = {}
		if (!['yes', 'no'].includes(data.joinOrganisation)) {
			errors.joinOrganisation = 'Select yes if you want to request to join this organisation'
		}
		if (data.joinOrganisation === 'yes' && !data.shareDetailsConsent.includes('yes')) {
			errors.shareDetailsConsent = 'Confirm that you understand your name and email address will be shared with the administrator for this organisation'
		}
		if (Object.keys(errors).length) {
			return renderValidationErrors(req, res, 'join-organisation', errors)
		}
		redirectAfterPost(req, res, 'join-organisation', data.joinOrganisation === 'yes' ? 'invite-sent' : 'cannot-continue')
	})

	router.get('/v2/registration/invite-sent', (req, res) => renderPage(req, res, 'v2/registration/invite-sent', 'invite-sent'))
	router.post('/v2/registration/invite-sent', (req, res) => {
		if (getData(req).entryPoint === 'candidate') {
			return res.redirect(getData(req).candidateServicePath || '/v2/candidates/fleet-portal')
		}
		redirectAfterPost(req, res, 'invite-sent', 'home')
	})

	router.get('/v2/registration/cannot-continue', (req, res) => renderPage(req, res, 'v2/registration/cannot-continue', 'cannot-continue'))
	router.post('/v2/registration/cannot-continue', (req, res) => redirectAfterPost(req, res, 'cannot-continue', 'home'))

	router.get('/v2/registration/organisation-activities', (req, res) => renderPage(req, res, 'v2/registration/organisation-activities', 'organisation-activities'))
	router.post('/v2/registration/organisation-activities', (req, res) => {
		const data = getData(req)
		const selectedActivities = text((req.body || {}).organisationActivities)
		if (!['buyer', 'supplier', 'both'].includes(selectedActivities)) {
			data.organisationActivities = selectedActivities
			return renderValidationErrors(req, res, 'organisation-activities', {
				organisationActivities: 'Select whether you want to register your organisation as a buyer, supplier or both'
			})
		}
		if (selectedActivities !== data.organisationActivities) {
			delete data.hasCompaniesHouseNumber
			delete data.companiesHouseNumber
			delete data.companiesHouseDetails
			delete data.organisationIsCorrect
			delete data.selectedRegistry
			delete data.matchingOrganisationName
			delete data.registryNumber
			delete data.organisationName
			delete data.organisationPostcode
			delete data.organisationAddresses
			delete data.selectedOrganisationAddress
			delete data.addressLine1
			delete data.addressLine2
			delete data.addressTown
			delete data.addressPostcode
			delete data.internationalAddressLine1
			delete data.internationalAddressLine2
			delete data.internationalTown
			delete data.internationalPostcode
			delete data.internationalCountry
			delete data.organisationAddressRoute
			delete data.organisationDetailsRoute
		}
		data.organisationActivities = selectedActivities
		if (data.organisationActivities === 'buyer') {
			data.organisationDetailsRoute = 'manual'
			return redirectAfterPost(req, res, 'organisation-activities', 'registry-check')
		}
		redirectAfterPost(req, res, 'organisation-activities', 'companies-house-check')
	})

	router.get('/v2/registration/organisation-description', (req, res) => renderPage(req, res, 'v2/registration/organisation-description', 'organisation-description'))
	router.post('/v2/registration/organisation-description', (req, res) => {
		const data = getData(req)
		const selected = selections((req.body || {}).organisationDescription)
		const options = ['sme', 'vcse', 'supported-employment-provider', 'public-service-mutual', 'none']
		data.organisationDescription = selected.filter(value => options.includes(value))
		if (!selected.length || selected.some(value => !options.includes(value))) {
			return renderValidationErrors(req, res, 'organisation-description', {
				organisationDescription: 'Select which descriptions apply to your organisation, or select none of these'
			})
		}
		if (selected.includes('none') && selected.length > 1) {
			return renderValidationErrors(req, res, 'organisation-description', {
				organisationDescription: 'Select descriptions that apply to your organisation, or select none of these, not both'
			})
		}
		redirectAfterPost(req, res, 'organisation-description', data.organisationActivities === 'both' ? 'organisation-type' : 'devolved-regulations')
	})

	router.get('/v2/registration/organisation-type', (req, res) => renderPage(req, res, 'v2/registration/organisation-type', 'organisation-type'))
	router.post('/v2/registration/organisation-type', (req, res) => {
		const data = getData(req)
		data.organisationType = text((req.body || {}).organisationType)
		if (!['central-government', 'local-government', 'public-body', 'private-sector', 'other'].includes(data.organisationType)) {
			return renderValidationErrors(req, res, 'organisation-type', {
				organisationType: 'Select your buyer organisation type'
			})
		}
		redirectAfterPost(req, res, 'organisation-type', 'devolved-regulations')
	})

	router.get('/v2/registration/devolved-regulations', (req, res) => renderPage(req, res, 'v2/registration/devolved-regulations', 'devolved-regulations'))
	router.post('/v2/registration/devolved-regulations', (req, res) => {
		const data = getData(req)
		data.devolvedRegulations = text((req.body || {}).devolvedRegulations)
		if (!['Northern Ireland', 'Scotland', 'Wales', 'none'].includes(data.devolvedRegulations)) {
			return renderValidationErrors(req, res, 'devolved-regulations', {
				devolvedRegulations: 'Select which devolved nation regulations apply to your organisation'
			})
		}
		redirectAfterPost(req, res, 'devolved-regulations', 'check-answers')
	})

	router.get('/v2/registration/check-answers', (req, res) => renderPage(req, res, 'v2/registration/check-answers', 'check-answers'))
	router.post('/v2/registration/check-answers', (req, res) => {
		const value = (req.body || {}).privacyNotice
		getData(req).privacyNotice = value === undefined ? [] : Array.isArray(value) ? value : [value]
		redirectAfterPost(req, res, 'check-answers', 'account-created')
	})

	router.get('/v2/registration/account-created', (req, res) => {
		const data = getData(req)
		if (!data.organisationId) {
			data.organisationId = `ORG-${randomInt(10000000, 100000000)}`
		}
		if (data.entryPoint === 'candidate' && data.candidateServiceName === 'Fleet Portal') {
			data.fleetPortalSignedIn = true
		}
		if (data.entryPoint === 'candidate' && data.candidateServiceName === 'GCA') {
			data.gcaSignedIn = true
		}
		if (data.entryPoint === 'candidate' && data.candidateServiceName === 'Kahootz') {
			data.kahootzSignedIn = true
		}
		if (data.entryPoint === 'candidate' && data.candidateServiceName === 'Digital Marketplace') {
			data.digitalMarketplaceSignedIn = true
		}
		if (data.entryPoint === 'candidate' && data.candidateServiceName === 'Digital Foundation') {
			data.digitalFoundationSignedIn = true
		}
		if (data.entryPoint === 'candidate' && data.candidateServiceName === 'RMI') {
			data.rmiSignedIn = true
		}
		renderPage(req, res, 'v2/registration/account-created', 'account-created')
	})
	router.get('/v2/organisation-home', (req, res) => renderPage(req, res, 'v2/organisation-home', 'organisation-home'))
	router.get('/v2/edit-organisation-details', (req, res) => renderPage(req, res, 'v2/edit-organisation-details', 'edit-organisation-details'))
	router.post('/v2/edit-organisation-details', (req, res) => {
		const data = req.session.data
		for (const field of editableOrganisationFields) delete data[field]
		Object.assign(data, req.session.organisationEditDraft)
		delete req.session.organisationEditDraft
		res.redirect('/v2/organisation-home')
	})
	router.get('/v2/registration/organisation-home', (req, res) => res.redirect('/v2/organisation-home'))
	router.get('/v2/registration/sign-out', (req, res) => {
		resetRegistration(getData(req), false)
		res.redirect('/v2/registration')
	})

	router.get('/v2/registration/candidate-service', (req, res) => res.redirect('/v2/registration/account-created'))
	router.post('/v2/registration/candidate-service', (req, res) => res.redirect('/v2/registration/account-created'))
}
