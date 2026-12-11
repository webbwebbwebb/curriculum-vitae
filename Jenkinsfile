pipeline {
    agent {
        label 'cv'
    }
    tools {
        nodejs 'node-16.12.0'
    }
    options {
        // This is required if you want to clean before build
        skipDefaultCheckout(true)
    }

    stages {
        stage('Build') {
            steps {
                cleanWs()
                checkout scm
                sh label: 'Build site',
                   script: '''
                        node_version=$(node --version)
                        echo "Node.js $node_version"
                        test "$node_version" = v16.12.0
                        npm --version
                        rm -f curriculum-vitae-*.tgz
                        npm install
                        CHROMIUM_NO_SANDBOX=1 npm run-script build
                    '''
                sh label: 'Copy site',
                   script: '''
                        rsync --recursive --delete-after "$WORKSPACE/dist/" /var/curriculum-vitae/site
                    '''
            }
        }
    }
}
